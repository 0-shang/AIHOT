import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { config } from "@aihot/backend/config";
import {
  buildUserSessionCookie,
  clearUserSessionCookie,
  loginUser,
  logoutUser,
  registerUser,
  UserAuthError,
  userSessionPrincipal,
  type UserPrincipal,
} from "@aihot/backend/users/auth";
import {
  createComment,
  createDraftSave,
  deleteComment,
  deleteDraftSave,
  listComments,
  listDraftSaves,
  toggleCommentLike,
} from "@aihot/backend/users/community";
import { sendProblem } from "../http/respond.ts";

const secure = () => config.siteUrl.startsWith("https://");

// In-memory sliding-window rate limiter to protect 2G/40G VPS from spam/bots
const rateMap = new Map<string, number[]>();
function isRateLimited(bucket: string, ip: string, maxHits: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateMap.size > 5000) rateMap.clear();
  const key = `${bucket}:${ip}`;
  const recent = (rateMap.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  rateMap.set(key, recent);
  return recent.length > maxHits;
}

async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<UserPrincipal | null> {
  const user = await userSessionPrincipal(req.headers.cookie);
  if (!user) {
    sendProblem(req, reply, { status: 401, code: "unauthorized", detail: "请先登录后再操作" });
    return null;
  }
  return user;
}

export function registerCommunity(app: FastifyInstance) {
  // ── User Auth ───────────────────────────────────────────────────────────────────────────

  app.get("/api/user/me", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const user = await userSessionPrincipal(req.headers.cookie);
    return reply.send({ user });
  });

  app.post("/api/user/register", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    if (isRateLimited("reg", String(req.ip), 8, 15 * 60_000)) {
      return sendProblem(req, reply, { status: 429, code: "rate_limited", detail: "注册请求过于频繁，请稍后再试" });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const { user, token } = await registerUser({
        username: String(body.username ?? ""),
        password: String(body.password ?? ""),
        displayName: body.displayName ? String(body.displayName) : undefined,
        userAgent: req.headers["user-agent"],
      });
      reply.header("Set-Cookie", buildUserSessionCookie(token, secure()));
      return reply.code(201).send({ user });
    } catch (err) {
      if (err instanceof UserAuthError) {
        return sendProblem(req, reply, { status: err.status, code: err.code, detail: err.message });
      }
      throw err;
    }
  });

  app.post("/api/user/login", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    if (isRateLimited("login", String(req.ip), 15, 15 * 60_000)) {
      return sendProblem(req, reply, { status: 429, code: "rate_limited", detail: "登录尝试过多，请 15 分钟后再试" });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const { user, token } = await loginUser({
        username: String(body.username ?? ""),
        password: String(body.password ?? ""),
        userAgent: req.headers["user-agent"],
      });
      reply.header("Set-Cookie", buildUserSessionCookie(token, secure()));
      return reply.send({ user });
    } catch (err) {
      if (err instanceof UserAuthError) {
        return sendProblem(req, reply, { status: err.status, code: err.code, detail: err.message });
      }
      throw err;
    }
  });

  app.post("/api/user/logout", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    await logoutUser(req.headers.cookie);
    reply.header("Set-Cookie", clearUserSessionCookie(secure()));
    return reply.send({ ok: true });
  });

  // ── Fan Comments & Likes ────────────────────────────────────────────────────────────────

  app.get("/api/community/comments", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const q = (req.query ?? {}) as Record<string, string>;
    const targetType = q.targetType === "draft_sim" ? "draft_sim" : "item";
    const targetId = String(q.targetId ?? "").trim();
    if (!targetId) {
      return sendProblem(req, reply, { status: 400, code: "invalid_request", detail: "Missing targetId" });
    }
    const user = await userSessionPrincipal(req.headers.cookie);
    const items = await listComments({ targetType, targetId, viewerUserId: user?.id ?? null });
    return reply.send({ items });
  });

  app.post("/api/community/comments", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const user = await requireUser(req, reply);
    if (!user) return;
    if (isRateLimited("comment", String(user.id), 15, 5 * 60_000)) {
      return sendProblem(req, reply, { status: 429, code: "rate_limited", detail: "发言太快了，请稍等片刻" });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const targetType = body.targetType === "draft_sim" ? "draft_sim" : "item";
    const targetId = String(body.targetId ?? "").trim();
    if (!targetId) {
      return sendProblem(req, reply, { status: 400, code: "invalid_request", detail: "Missing targetId" });
    }
    try {
      const comment = await createComment({
        userId: user.id,
        targetType,
        targetId,
        body: String(body.body ?? ""),
      });
      return reply.code(201).send({ comment });
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 400) {
        return sendProblem(req, reply, { status: 400, code: "invalid_request", detail: (err as Error).message });
      }
      throw err;
    }
  });

  app.post("/api/community/comments/:id/like", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const user = await requireUser(req, reply);
    if (!user) return;
    const id = Number.parseInt((req.params as { id: string }).id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return sendProblem(req, reply, { status: 400, code: "invalid_request", detail: "Invalid comment id" });
    }
    const res = await toggleCommentLike({ userId: user.id, commentId: id });
    return reply.send(res);
  });

  app.delete("/api/community/comments/:id", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const user = await requireUser(req, reply);
    if (!user) return;
    const id = Number.parseInt((req.params as { id: string }).id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return sendProblem(req, reply, { status: 400, code: "invalid_request", detail: "Invalid comment id" });
    }
    const ok = await deleteComment({ userId: user.id, commentId: id });
    if (!ok) return sendProblem(req, reply, { status: 404, code: "not_found", detail: "评论不存在或无权删除" });
    return reply.send({ ok: true });
  });

  // ── Draft Simulation Saves ──────────────────────────────────────────────────────────────

  app.get("/api/community/draft-saves", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const user = await requireUser(req, reply);
    if (!user) return;
    const items = await listDraftSaves(user.id);
    return reply.send({ items });
  });

  app.post("/api/community/draft-saves", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const user = await requireUser(req, reply);
    if (!user) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const save = await createDraftSave({
        userId: user.id,
        title: String(body.title ?? "2027 选秀模拟记录"),
        simSeeds: String(body.simSeeds ?? ""),
        summary: body.summary ? String(body.summary) : null,
      });
      return reply.code(201).send({ save });
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 400) {
        return sendProblem(req, reply, { status: 400, code: "invalid_request", detail: (err as Error).message });
      }
      throw err;
    }
  });

  app.delete("/api/community/draft-saves/:id", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    const user = await requireUser(req, reply);
    if (!user) return;
    const id = Number.parseInt((req.params as { id: string }).id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return sendProblem(req, reply, { status: 400, code: "invalid_request", detail: "Invalid save id" });
    }
    const ok = await deleteDraftSave({ userId: user.id, saveId: id });
    if (!ok) return sendProblem(req, reply, { status: 404, code: "not_found", detail: "记录不存在" });
    return reply.send({ ok: true });
  });
}
