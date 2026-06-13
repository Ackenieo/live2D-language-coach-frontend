import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Live2DStage } from './modules/live2d/Live2DStage.tsx';
import { ChatPanel } from './modules/chat/ChatPanel.tsx';
import { LoginPage } from './modules/auth/LoginPage.tsx';
import { getStoredAuth, getAccessToken, logout as doLogout } from './lib/auth.ts';
import type { AuthTokens } from './lib/auth.ts';
import {
  defaultAvatarId,
  getAvatar,
  listAvatars,
} from './modules/live2d/avatarManifest.ts';
import type { StageTransform } from './modules/live2d/live2dEngine.ts';
import { inferExpression, volumeToMouthOpen } from './modules/live2d/expressionController.ts';
import {
  connectWebSocket,
  sendBinary,
  sendJson,
  closeWs,
} from './modules/media/useWebSocket.ts';
import {
  startAudioCapture,
  stopAudioCapture,
  playAudioChunk,
  stopPlayback,
} from './modules/media/useAudioCapture.ts';
import {
  startVisionCapture,
  stopVisionCapture,
} from './modules/media/useVisionCapture.ts';

export type RealtimeMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  type: 'user_subtitle' | 'ai_subtitle' | 'ai_subtitle_complete' | 'system';
  turnId?: string;
  grammarCorrection?: string;
  pronunciationScore?: string;
  isStreaming?: boolean;
};

type GenericRealtimeInboundMessage = {
  type: string;
  text?: string;
  turnId?: string;
  sessionId?: string;
  reconnect?: boolean;
  suggestedGrade?: string;
  accuracyGrade?: string;
  fluencyGrade?: string;
  completionGrade?: string;
};

type RealtimeConfig = {
  lang: 'en' | 'zh';
  role: string;
  vision: 'on' | 'off';
};

type CallStatus = 'idle' | 'connecting' | 'connected' | 'calling' | 'error';

const DEFAULT_REALTIME_CONFIG: RealtimeConfig = {
  lang: 'en',
  role: 'English Coach',
  vision: 'off',
};

function formatPronunciationScore(msg: {
  suggestedGrade?: string;
  accuracyGrade?: string;
  fluencyGrade?: string;
  completionGrade?: string;
}) {
  return `总评 ${msg.suggestedGrade ?? '-'} / 准确度 ${msg.accuracyGrade ?? '-'} / 流利度 ${msg.fluencyGrade ?? '-'} / 完整度 ${msg.completionGrade ?? '-'}`;
}

function appendSystemMessage(setMessages: React.Dispatch<React.SetStateAction<RealtimeMessage[]>>, content: string) {
  setMessages((prev) => [...prev, {
    id: crypto.randomUUID(),
    role: 'system',
    type: 'system',
    content,
  }]);
}

function applyRealtimeMessage(prev: RealtimeMessage[], msg: GenericRealtimeInboundMessage): RealtimeMessage[] {
  // 生命周期消息：不加入消息列表
  if (msg.type === 'connected' || msg.type === 'reconnected' || msg.type === 'config_updated') {
    return prev;
  }

  if (msg.type === 'ai_subtitle') {
    const text = typeof msg.text === 'string' ? msg.text : '';
    const last = prev[prev.length - 1];
    if (last?.role === 'assistant') {
      const updatedLast: RealtimeMessage = {
        ...last,
        type: 'ai_subtitle',
        isStreaming: true,
        content: `${last.content}${text}`,
      };
      return [...prev.slice(0, -1), updatedLast];
    }
    return [...prev, {
      id: crypto.randomUUID(),
      role: 'assistant',
      type: 'ai_subtitle',
      content: text,
      isStreaming: true,
    }];
  }

  if (msg.type === 'ai_subtitle_complete') {
    const text = typeof msg.text === 'string' ? msg.text : '';
    const last = prev[prev.length - 1];
    if (last?.role === 'assistant') {
      const updatedLast: RealtimeMessage = {
        ...last,
        type: 'ai_subtitle_complete',
        isStreaming: false,
        content: text || last.content,
      };
      return [...prev.slice(0, -1), updatedLast];
    }
    return [...prev, {
      id: crypto.randomUUID(),
      role: 'assistant',
      type: 'ai_subtitle_complete',
      content: text,
      isStreaming: false,
    }];
  }

  if (msg.type === 'user_subtitle') {
    return [...prev, {
      id: msg.turnId || crypto.randomUUID(),
      turnId: msg.turnId,
      role: 'user',
      type: 'user_subtitle',
      content: typeof msg.text === 'string' ? msg.text : '',
      grammarCorrection: '',
      pronunciationScore: '',
    }];
  }

  if (msg.type === 'grammar_correction' && msg.turnId) {
    return prev.map((item) => (
      item.turnId === msg.turnId
        ? { ...item, grammarCorrection: typeof msg.text === 'string' ? msg.text : '' }
        : item
    ));
  }

  if (msg.type === 'pronunciation_score' && msg.turnId) {
    const scoreText = formatPronunciationScore({
      suggestedGrade: msg.suggestedGrade,
      accuracyGrade: msg.accuracyGrade,
      fluencyGrade: msg.fluencyGrade,
      completionGrade: msg.completionGrade,
    });
    return prev.map((item) => (
      item.turnId === msg.turnId
        ? { ...item, pronunciationScore: scoreText }
        : item
    ));
  }

  if (typeof msg.text === 'string' && msg.text) {
    return [...prev, {
      id: crypto.randomUUID(),
      role: 'system',
      type: 'system',
      content: `[${msg.type}] ${msg.text}`,
    }];
  }

  return prev;
}

function App() {
  // ---- auth ----
  const [auth, setAuth] = useState<AuthTokens | null>(() => getStoredAuth());
  const [isLoggedIn, setIsLoggedIn] = useState(() => !!getStoredAuth()?.accessToken);
  const sessionIdRef = useRef<string | null>(null);

  function handleLogin(tokens: AuthTokens) {
    setAuth(tokens);
    setIsLoggedIn(true);
  }

  const handleLogout = useCallback(() => {
    if (wsRef.current) {
      try { sendJson(wsRef.current, { type: 'finish' }); } catch { /* ignore */ }
      closeWs(wsRef.current);
    }
    stopAudioCapture();
    stopPlayback();
    if (videoRef.current) stopVisionCapture(videoRef.current);
    setVisionOn(false);
    setCallStatus('idle');
    doLogout();
    setAuth(null);
    setIsLoggedIn(false);
    sessionIdRef.current = null;
  }, []);

  // ---- avatar / live2D ----
  const [avatarId, setAvatarId] = useState(defaultAvatarId);
  const avatar = getAvatar(avatarId);
  const [transform, setTransform] = useState<StageTransform>(avatar.transformDefaults);
  const [messages, setMessages] = useState<RealtimeMessage[]>([]);
  const [expressionId, setExpressionId] = useState('neutral');
  const [expressionFile, setExpressionFile] = useState('');
  const [mouthOpen, setMouthOpen] = useState(0);
  const [realtimeConfig, setRealtimeConfig] = useState<RealtimeConfig>(DEFAULT_REALTIME_CONFIG);

  const wsRef = useRef<WebSocket | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [callStatus, setCallStatus] = useState<CallStatus>('idle');
  const [visionOn, setVisionOn] = useState(false);
  const [visionThreshold, setVisionThreshold] = useState(0.9);
  const manualStopRef = useRef(false);

  const wsConnected = callStatus === 'connected' || callStatus === 'calling';
  const isCalling = callStatus === 'calling';
  const isConnecting = callStatus === 'connecting';

  useEffect(() => {
    setTransform(avatar.transformDefaults);
    setExpressionId('neutral');
    setExpressionFile('');
  }, [avatarId, avatar.transformDefaults]);

  function cleanupCallState(nextStatus: CallStatus = 'idle') {
    stopAudioCapture();
    stopPlayback();
    if (videoRef.current) {
      stopVisionCapture(videoRef.current);
    }
    setVisionOn(false);
    setRealtimeConfig((prev) => ({ ...prev, vision: 'off' }));
    setCallStatus(nextStatus);
    setMouthOpen(0);
    wsRef.current = null;
  }

  function sendRealtimeConfig(ws: WebSocket | null, config: RealtimeConfig = realtimeConfig) {
    sendJson(ws, {
      type: 'config',
      lang: config.lang,
      role: config.role,
      vision: config.vision,
    });
  }

  useEffect(() => {
    if (wsConnected && wsRef.current) {
      sendRealtimeConfig(wsRef.current);
    }
  }, [realtimeConfig, wsConnected]);

  const callStatusText = useMemo(() => {
    if (callStatus === 'connecting') return '连接中';
    if (callStatus === 'calling') return '通话中';
    if (callStatus === 'connected') return '已连接';
    if (callStatus === 'error') return '连接异常';
    return '未连接';
  }, [callStatus]);

  async function updateExpressionFromText(text: string) {
    if (!text.trim()) return;
    const expr = await inferExpression(avatar, text);
    setExpressionId(expr.id);
    setExpressionFile(expr.file);
  }

  async function startCall() {
    if (isCalling || isConnecting) return;

    const token = getAccessToken();
    if (!token) {
      appendSystemMessage(setMessages, '登录已过期，请重新登录');
      handleLogout();
      return;
    }

    manualStopRef.current = false;
    setCallStatus('connecting');
    setMessages([]);
    setMouthOpen(0);

    const ws = connectWebSocket('/ws/bailian', {
      onOpen: () => {
        wsRef.current = ws;
        setCallStatus('connected');
        sendRealtimeConfig(ws);
        sendJson(ws, { type: 'start' });
        setCallStatus('calling');
      },
      onClose: () => {
        const wasUnexpected = !manualStopRef.current;
        cleanupCallState(wasUnexpected ? 'error' : 'idle');
        if (wasUnexpected) {
          appendSystemMessage(setMessages, '实时通话已断开');
        }
        manualStopRef.current = false;
      },
      onError: () => {
        setCallStatus('error');
        appendSystemMessage(setMessages, 'WebSocket 连接异常');
      },
      onAudio: (data) => {
        playAudioChunk(data, {
          onVolume: (vol) => setMouthOpen(volumeToMouthOpen(vol * 255)),
        });
      },
      onMessage: (msg) => {
        const nextMsg = msg as GenericRealtimeInboundMessage;

        // 处理生命周期消息
        if (nextMsg.type === 'connected' || nextMsg.type === 'reconnected') {
          if (nextMsg.sessionId) {
            sessionIdRef.current = nextMsg.sessionId;
          }
        }

        setMessages((prev) => applyRealtimeMessage(prev, nextMsg));

        if ((nextMsg.type === 'ai_subtitle' || nextMsg.type === 'ai_subtitle_complete') && typeof nextMsg.text === 'string') {
          void updateExpressionFromText(nextMsg.text);
        }
      },
    }, token);

    wsRef.current = ws;

    try {
      await startAudioCapture({
        onAudioData: (buffer) => sendBinary(wsRef.current, buffer),
      });
    } catch (error) {
      console.error(error);
      appendSystemMessage(setMessages, '无法获取麦克风权限或启动语音采集');
      manualStopRef.current = true;
      closeWs(wsRef.current);
      cleanupCallState('error');
    }
  }

  function stopCall() {
    if (!wsRef.current && !isCalling && !isConnecting) return;

    manualStopRef.current = true;
    if (videoRef.current) {
      stopVisionCapture(videoRef.current);
    }
    setVisionOn(false);
    setRealtimeConfig((prev) => ({ ...prev, vision: 'off' }));

    sendJson(wsRef.current, { type: 'config', lang: realtimeConfig.lang, role: realtimeConfig.role, vision: 'off' });
    sendJson(wsRef.current, { type: 'finish' });
    closeWs(wsRef.current);

    stopAudioCapture();
    stopPlayback();
    setCallStatus('idle');
    setMouthOpen(0);
    wsRef.current = null;
  }

  function toggleVision() {
    if (!videoRef.current || !wsRef.current || !wsConnected) return;

    if (visionOn) {
      stopVisionCapture(videoRef.current);
      setVisionOn(false);
      const nextConfig = { ...realtimeConfig, vision: 'off' as const };
      setRealtimeConfig(nextConfig);
      sendRealtimeConfig(wsRef.current, nextConfig);
      return;
    }

    void startVisionCapture(
      videoRef.current,
      (base64) => {
        sendJson(wsRef.current, { type: 'screenshot', image: base64 });
      },
      { similarityThreshold: visionThreshold },
    ).then(() => {
      setVisionOn(true);
      const nextConfig = { ...realtimeConfig, vision: 'on' as const };
      setRealtimeConfig(nextConfig);
      sendRealtimeConfig(wsRef.current, nextConfig);
    }).catch((error) => {
      console.error(error);
      appendSystemMessage(setMessages, '无法获取摄像头权限');
      setVisionOn(false);
      setRealtimeConfig((prev) => ({ ...prev, vision: 'off' }));
    });
  }

  // ---- render ----
  if (!isLoggedIn) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) 360px',
        height: '100vh',
        overflow: 'hidden',
        background: '#111',
        color: '#eee',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, padding: 16, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap', flex: '0 0 auto' }}>
          <select
            value={avatarId}
            onChange={(e) => setAvatarId(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.15)',
              background: 'rgba(255,255,255,0.05)',
              color: '#eee',
              fontSize: 14,
            }}
          >
            {listAvatars().map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#ccc' }}>
            语言
            <select
              value={realtimeConfig.lang}
              onChange={(e) => setRealtimeConfig((prev) => ({ ...prev, lang: e.target.value as RealtimeConfig['lang'] }))}
              style={{
                padding: '8px 10px',
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.15)',
                background: 'rgba(255,255,255,0.05)',
                color: '#eee',
                fontSize: 13,
              }}
            >
              <option value="en">English</option>
              <option value="zh">中文</option>
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#ccc' }}>
            角色
            <input
              value={realtimeConfig.role}
              onChange={(e) => setRealtimeConfig((prev) => ({ ...prev, role: e.target.value }))}
              style={{
                padding: '8px 12px',
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.15)',
                background: 'rgba(255,255,255,0.05)',
                color: '#eee',
                fontSize: 13,
              }}
            />
          </label>

          <button
            onClick={handleLogout}
            title={auth?.phone ?? ''}
            style={{
              marginLeft: 'auto',
              padding: '6px 14px',
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.12)',
              background: 'rgba(255,255,255,0.05)',
              color: '#999',
              cursor: 'pointer',
              fontSize: 12,
            }}
          >
            退出登录
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <Live2DStage
            avatar={avatar}
            expressionId={expressionId}
            expressionFile={expressionFile}
            mouthOpen={mouthOpen}
            transform={transform}
            onTransformChange={setTransform}
          />
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 12, alignItems: 'center', flexWrap: 'wrap', flex: '0 0 auto' }}>
          {!isCalling ? (
            <button
              onClick={startCall}
              disabled={isConnecting}
              style={{
                padding: '10px 24px',
                borderRadius: 20,
                border: 0,
                background: 'linear-gradient(135deg, #667eea, #764ba2)',
                color: '#fff',
                cursor: isConnecting ? 'progress' : 'pointer',
                opacity: isConnecting ? 0.7 : 1,
                fontSize: 14,
              }}
            >
              {isConnecting ? '连接中...' : '开始通话'}
            </button>
          ) : (
            <button onClick={stopCall} style={{ padding: '10px 24px', borderRadius: 20, border: 0, background: 'linear-gradient(135deg, #f093fb, #f5576c)', color: '#fff', cursor: 'pointer', fontSize: 14 }}>结束通话</button>
          )}
          {isCalling && (
            <>
              <button onClick={toggleVision} style={{ padding: '10px 24px', borderRadius: 20, border: 0, background: visionOn ? 'linear-gradient(135deg, #fa709a, #fee140)' : 'linear-gradient(135deg, #43e97b, #38f9d7)', color: '#111', cursor: 'pointer', fontSize: 14 }}>
                {visionOn ? '关闭视觉' : '开启视觉'}
              </button>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#bbb' }}>
                相似阈值 {visionThreshold.toFixed(2)}
                <input
                  type="range"
                  min="0.5"
                  max="0.99"
                  step="0.01"
                  value={visionThreshold}
                  onChange={(e) => setVisionThreshold(Number(e.target.value))}
                />
              </label>
            </>
          )}
          <span style={{ fontSize: 12, color: wsConnected ? '#4a4' : callStatus === 'error' ? '#f88' : '#666' }}>
            {callStatusText}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden', borderLeft: '1px solid rgba(255,255,255,0.08)', background: 'rgba(20,22,28,0.9)' }}>
        <ChatPanel messages={messages} />
      </div>

      {/* 隐藏的 video 元素，用于摄像头视觉采集 */}
      <video ref={videoRef} autoPlay playsInline muted style={{ display: 'none' }} />
    </div>
  );
}

export default App;
