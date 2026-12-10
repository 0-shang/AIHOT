import { useEffect, useState } from "react";
import { relativeTime } from "../../lib/format";
import { AuthModal, useCurrentUser } from "./AuthModal";
import {
  deleteComment,
  fetchComments,
  postComment,
  toggleCommentLike,
  type CommentItem,
} from "./userApi";

export function CommentSection({
  targetType,
  targetId,
  title = "评论区",
}: {
  targetType: "item" | "draft_sim";
  targetId: string;
  title?: string;
}) {
  const { user } = useCurrentUser();
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  const load = () => {
    fetchComments(targetType, targetId)
      .then((items) => setComments(items))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setLoading(true);
    load();
  }, [targetType, targetId, user?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthOpen(true);
      return;
    }
    const text = body.trim();
    if (!text) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await postComment({ targetType, targetId, body: text });
      setComments((prev) => [created, ...prev]);
      setBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "发布失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLike = async (c: CommentItem) => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    try {
      const res = await toggleCommentLike(c.id);
      setComments((prev) =>
        prev.map((x) => (x.id === c.id ? { ...x, likedByMe: res.liked, likesCount: res.likesCount } : x)),
      );
    } catch {}
  };

  const handleDelete = async (id: number) => {
    try {
      await deleteComment(id);
      setComments((prev) => prev.filter((x) => x.id !== id));
    } catch {}
  };

  return (
    <section className="mt-8 pt-6 border-t border-line-soft">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15.5px] font-black text-ink tracking-tight">
          {title}
          <span className="ml-2 text-[12px] font-semibold text-ink-4 num">{comments.length} 条</span>
        </h2>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-line bg-surface p-3 mb-4">
        <textarea
          rows={2}
          maxLength={500}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onFocus={() => {
            if (!user) setAuthOpen(true);
          }}
          placeholder={user ? `以 ${user.displayName} 的身份聊聊你的看法...` : "登录后即可发表评论、为球迷观点点赞"}
          className="w-full resize-none bg-transparent text-[13.5px] text-ink placeholder:text-ink-4 outline-none"
        />
        {error && <div className="mt-1.5 text-[12px] text-accent">{error}</div>}
        <div className="mt-2 pt-2 border-t border-line-soft flex items-center justify-between">
          <span className="text-[11px] text-ink-4">{body.length}/500</span>
          <button
            type="submit"
            disabled={submitting || (!!user && body.trim().length === 0)}
            className="px-3.5 py-1.5 rounded-lg bg-ink text-surface text-[12px] font-bold hover:opacity-90 disabled:opacity-40 transition-all"
          >
            {submitting ? "发送中..." : user ? "发表评论" : "登录后发言"}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="py-6 text-center text-[12.5px] text-ink-4">加载评论中...</div>
      ) : comments.length === 0 ? (
        <div className="py-6 text-center text-[12.5px] text-ink-4">暂无评论，来抢个沙发聊聊吧</div>
      ) : (
        <div className="divide-y divide-line-soft rounded-xl border border-line bg-surface px-3.5">
          {comments.map((c) => (
            <div key={c.id} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="size-6 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0"
                    style={{ backgroundColor: c.author.avatarColor }}
                  >
                    {c.author.displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-[13px] font-bold text-ink truncate">{c.author.displayName}</span>
                </div>
                <span className="text-[11px] text-ink-4 shrink-0">{relativeTime(c.createdAt)}</span>
              </div>
              <p className="mt-1.5 pl-8 text-[13.5px] leading-relaxed text-ink-2 whitespace-pre-wrap break-words">
                {c.body}
              </p>
              <div className="mt-1.5 pl-8 flex items-center gap-4 text-[11.5px] text-ink-3">
                <button
                  type="button"
                  onClick={() => handleLike(c)}
                  className={`inline-flex items-center gap-1 transition-colors ${
                    c.likedByMe ? "text-accent font-bold" : "hover:text-ink"
                  }`}
                >
                  <span>{c.likedByMe ? "已赞" : "赞"}</span>
                  {c.likesCount > 0 && <span className="num">{c.likesCount}</span>}
                </button>
                {c.isMine && (
                  <button
                    type="button"
                    onClick={() => handleDelete(c.id)}
                    className="text-ink-4 hover:text-accent transition-colors"
                  >
                    删除
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </section>
  );
}
