import { useEffect, useRef } from 'react';
import type { RealtimeMessage } from '../../types/session.ts';

type ChatPanelProps = {
  messages: RealtimeMessage[];
};

function labelForMessage(msg: RealtimeMessage) {
  if (msg.role === 'user') return 'You';
  if (msg.role === 'assistant') return msg.isStreaming ? 'Assistant · streaming' : 'Assistant';
  return 'System';
}

function bubbleStyle(msg: RealtimeMessage) {
  if (msg.role === 'user') {
    return {
      alignSelf: 'flex-end',
      background: 'linear-gradient(135deg, #667eea, #764ba2)',
      color: '#fff',
      border: 'none',
    } as const;
  }

  if (msg.role === 'system') {
    return {
      alignSelf: 'center',
      background: 'rgba(255,255,255,0.04)',
      color: '#aaa',
      border: '1px dashed rgba(255,255,255,0.12)',
    } as const;
  }

  return {
    alignSelf: 'flex-start',
    background: 'rgba(255,255,255,0.08)',
    color: '#ddd',
    border: 'none',
  } as const;
}

export function ChatPanel({ messages }: ChatPanelProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden' }}>
      <div style={{ padding: '16px 16px 10px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div style={{ fontSize: 15, fontWeight: 600, color: '#f2f2f2' }}>实时字幕</div>
        <div style={{ marginTop: 4, fontSize: 12, color: '#888' }}>展示语音识别、AI 回复、语法纠错与发音评分</div>
      </div>

      <div ref={listRef} style={{ flex: 1, overflow: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.map((msg) => {
          const style = bubbleStyle(msg);
          return (
            <div
              key={msg.id}
              style={{
                maxWidth: '84%',
                alignSelf: style.alignSelf,
                padding: '10px 14px',
                borderRadius: 14,
                background: style.background,
                color: style.color,
                border: style.border,
                fontSize: 14,
                lineHeight: 1.5,
              }}
            >
              <div style={{ fontSize: 11, opacity: 0.65, marginBottom: 4 }}>
                {labelForMessage(msg)}
              </div>
              <div>{msg.content || '...'}</div>
              {msg.grammarCorrection && (
                <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.25)', fontSize: 12, opacity: 0.95 }}>
                  语法纠正：{msg.grammarCorrection}
                </div>
              )}
              {msg.pronunciationScore && (
                <div style={{ marginTop: 8, fontSize: 12, opacity: 0.9 }}>
                  {msg.pronunciationScore}
                </div>
              )}
            </div>
          );
        })}
        {messages.length === 0 && (
          <div style={{ color: '#666', textAlign: 'center', padding: 40 }}>
            开始通话后，实时字幕和评分会显示在这里
          </div>
        )}
      </div>
    </div>
  );
}
