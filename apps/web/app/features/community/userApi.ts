export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string;
  role: string;
  createdAt: string;
}

export interface CommentItem {
  id: number;
  targetType: "item" | "draft_sim";
  targetId: string;
  body: string;
  likesCount: number;
  likedByMe: boolean;
  isMine: boolean;
  createdAt: string;
  author: {
    id: number;
    username: string;
    displayName: string;
    avatarColor: string;
    joinedDays: number;
  };
}

export interface DraftSaveItem {
  id: number;
  title: string;
  simSeeds: string;
  summary: string | null;
  createdAt: string;
}

export const AUTH_EVENT = "cw-user-auth-changed";

export function notifyAuthChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AUTH_EVENT));
  }
}

async function jsonReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || data?.message || "请求失败，请稍后再试");
  }
  return data as T;
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    const res = await fetch("/api/user/me", { credentials: "include" });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: AuthUser | null };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function registerAccount(input: {
  username: string;
  password: string;
  displayName?: string;
}): Promise<AuthUser> {
  const data = await jsonReq<{ user: AuthUser }>("/api/user/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
  notifyAuthChanged();
  return data.user;
}

export async function loginAccount(input: { username: string; password: string }): Promise<AuthUser> {
  const data = await jsonReq<{ user: AuthUser }>("/api/user/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
  notifyAuthChanged();
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await jsonReq<{ ok: boolean }>("/api/user/logout", { method: "POST", body: "{}" });
  notifyAuthChanged();
}

export async function fetchComments(targetType: "item" | "draft_sim", targetId: string): Promise<CommentItem[]> {
  const res = await jsonReq<{ items: CommentItem[] }>(
    `/api/community/comments?targetType=${encodeURIComponent(targetType)}&targetId=${encodeURIComponent(targetId)}`,
  );
  return res.items;
}

export async function postComment(input: {
  targetType: "item" | "draft_sim";
  targetId: string;
  body: string;
}): Promise<CommentItem> {
  const res = await jsonReq<{ comment: CommentItem }>("/api/community/comments", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.comment;
}

export async function toggleCommentLike(commentId: number): Promise<{ liked: boolean; likesCount: number }> {
  return jsonReq<{ liked: boolean; likesCount: number }>(`/api/community/comments/${commentId}/like`, {
    method: "POST",
    body: "{}",
  });
}

export async function deleteComment(commentId: number): Promise<void> {
  await jsonReq<{ ok: boolean }>(`/api/community/comments/${commentId}`, { method: "DELETE" });
}

export async function fetchDraftSaves(): Promise<DraftSaveItem[]> {
  const res = await jsonReq<{ items: DraftSaveItem[] }>("/api/community/draft-saves");
  return res.items;
}

export async function createDraftSave(input: {
  title: string;
  simSeeds: string;
  summary?: string | null;
}): Promise<DraftSaveItem> {
  const res = await jsonReq<{ save: DraftSaveItem }>("/api/community/draft-saves", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.save;
}

export async function deleteDraftSave(saveId: number): Promise<void> {
  await jsonReq<{ ok: boolean }>(`/api/community/draft-saves/${saveId}`, { method: "DELETE" });
}
