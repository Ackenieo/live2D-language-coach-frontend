import { getAccessToken } from './auth.ts';
import type { GenericRealtimeInboundMessage, SessionReportResponse, SessionSummary } from '../types/session.ts';

export function formatDuration(durationSeconds: number) {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return '-';
  const minutes = Math.floor(durationSeconds / 60);
  const seconds = durationSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function normalizeSessionSummary(msg: GenericRealtimeInboundMessage): SessionSummary | null {
  if (!msg.sessionId) return null;
  return {
    sessionId: msg.sessionId,
    overallGrade: msg.overallGrade ?? msg.suggestedGrade ?? '-',
    accuracyGrade: msg.accuracyGrade ?? '-',
    fluencyGrade: msg.fluencyGrade ?? '-',
    completenessGrade: msg.completenessGrade ?? msg.completionGrade ?? '-',
    durationSeconds: typeof msg.durationSeconds === 'number' ? msg.durationSeconds : 0,
    turns: typeof msg.turnCount === 'number' ? msg.turnCount : 0,
    summary: msg.summary?.trim() || '本次会话已结束。',
    suggestions: Array.isArray(msg.suggestions) ? msg.suggestions : [],
  };
}

export async function fetchSessionReport(sessionId: string): Promise<Partial<SessionSummary>> {
  const token = getAccessToken();
  if (!token) {
    throw new Error('登录已过期，请重新登录');
  }

  const res = await fetch(`/api/chat/report/${sessionId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const json = await res.json() as SessionReportResponse;
  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.message || '获取会话报告失败');
  }

  return {
    sessionId: json.data.sessionId,
    overallGrade: json.data.overallGrade ?? '-',
    accuracyGrade: json.data.accuracyGrade ?? '-',
    fluencyGrade: json.data.fluencyGrade ?? '-',
    completenessGrade: json.data.completenessGrade ?? '-',
    durationSeconds: typeof json.data.durationSeconds === 'number' ? json.data.durationSeconds : 0,
    turns: typeof json.data.messageCount === 'number' ? json.data.messageCount : 0,
    suggestions: Array.isArray(json.data.suggestions) ? json.data.suggestions : [],
  };
}
