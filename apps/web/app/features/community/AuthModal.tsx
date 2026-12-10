import { useEffect, useState } from "react";
import {
  AUTH_EVENT,
  fetchCurrentUser,
  loginAccount,
  logoutAccount,
  registerAccount,
  type AuthUser,
} from "./userApi";

let cachedUser: AuthUser | null | undefined = undefined;

export function useCurrentUser() {
  const [user, setUser] = useState<AuthUser | null>(cachedUser ?? null);
  const [loaded, setLoaded] = useState(cachedUser !== undefined);

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      fetchCurrentUser().then((u) => {
        cachedUser = u;
        if (mounted) {
          setUser(u);
          setLoaded(true);
        }
      });
    };
    refresh();
    window.addEventListener(AUTH_EVENT, refresh);
    return () => {
      mounted = false;
      window.removeEventListener(AUTH_EVENT, refresh);
    };
  }, []);

  return { user, loaded };
}

export function AuthModal({
  open,
  onClose,
  onSuccess,
  initialMode = "login",
}: {
  open: boolean;
  onClose: () => void;
  onSuccess?: (user: AuthUser) => void;
  initialMode?: "login" | "register";
}) {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
      setMode(initialMode);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user =
        mode === "login"
          ? await loginAccount({ username, password })
          : await registerAccount({ username, password, displayName: displayName || undefined });
      onSuccess?.(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface border-t sm:border border-line rounded-t-2xl sm:rounded-2xl max-w-sm w-full p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="inline-flex bg-bg-sunk p-1 rounded-lg border border-line">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`px-3 py-1 rounded-md text-[13px] font-bold transition-all ${
                mode === "login" ? "bg-surface text-ink shadow-xs" : "text-ink-3"
              }`}
            >
              登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`px-3 py-1 rounded-md text-[13px] font-bold transition-all ${
                mode === "register" ? "bg-surface text-ink shadow-xs" : "text-ink-3"
              }`}
            >
              注册账号
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="size-7 rounded-full bg-bg-sunk text-ink-3 flex items-center justify-center text-xs hover:text-ink"
          >
            ✕
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-[12px] font-semibold text-ink-2 mb-1">用户名</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="2-24位中英文、数字或下划线"
              className="w-full h-10 px-3 rounded-lg border border-line bg-bg text-[13.5px] text-ink outline-none focus:border-ink"
            />
          </div>

          {mode === "register" && (
            <div>
              <label className="block text-[12px] font-semibold text-ink-2 mb-1">球迷昵称（选填）</label>
              <input
                type="text"
                maxLength={24}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="默认同用户名，用于评论区展示"
                className="w-full h-10 px-3 rounded-lg border border-line bg-bg text-[13.5px] text-ink outline-none focus:border-ink"
              />
            </div>
          )}

          <div>
            <label className="block text-[12px] font-semibold text-ink-2 mb-1">密码</label>
            <input
              type="password"
              required
              minLength={6}
              maxLength={72}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位"
              className="w-full h-10 px-3 rounded-lg border border-line bg-bg text-[13.5px] text-ink outline-none focus:border-ink"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[12px] text-accent">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-10 rounded-lg bg-ink text-surface text-[13.5px] font-bold hover:opacity-90 disabled:opacity-50 transition-all"
          >
            {busy ? "提交中..." : mode === "login" ? "立即登录" : "注册并登录"}
          </button>
        </form>
      </div>
    </div>
  );
}

export function UserAccountBar({ compact = false }: { compact?: boolean }) {
  const { user, loaded } = useCurrentUser();
  const [authOpen, setAuthOpen] = useState(false);

  if (!loaded) return null;

  return (
    <>
      {user ? (
        <div className={`flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 ${compact ? "" : "mx-1"}`}>
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="size-7 rounded-full flex items-center justify-center text-[11px] font-black text-white shrink-0"
              style={{ backgroundColor: user.avatarColor }}
            >
              {user.displayName.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-bold text-ink truncate">{user.displayName}</div>
              <div className="text-[10.5px] text-ink-4 truncate">@{user.username}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => logoutAccount().catch(() => {})}
            className="text-[11px] font-semibold text-ink-3 hover:text-ink shrink-0 px-1.5 py-1"
          >
            退出
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAuthOpen(true)}
          className={`flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[12.5px] font-bold text-ink hover:bg-bg-sunk transition-colors ${compact ? "w-full" : "mx-1 w-[calc(100%-8px)]"}`}
        >
          <span>登录 / 注册账号</span>
        </button>
      )}
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
}

export function MyAccountCard() {
  const { user } = useCurrentUser();
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");

  return (
    <>
      <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
        {user ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <span
                className="size-13 rounded-full flex items-center justify-center text-[19px] font-black text-white shrink-0"
                style={{ backgroundColor: user.avatarColor }}
              >
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="text-[16.5px] font-black text-ink truncate">{user.displayName}</div>
                <div className="text-[12px] text-ink-3 truncate mt-0.5">@{user.username}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => logoutAccount().catch(() => {})}
              className="rounded-lg border border-line bg-bg-sunk/60 px-3 py-1.5 text-[12px] font-semibold text-ink-2 hover:text-ink shrink-0"
            >
              退出
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3.5">
              <div className="size-13 rounded-full border border-dashed border-line-strong bg-bg-sunk flex items-center justify-center text-ink-3 shrink-0">
                <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="text-[16px] font-black text-ink">欢迎来到 ClutchWire</div>
              </div>
            </div>
            <div className="mt-3.5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthOpen(true);
                }}
                className="h-10 rounded-xl bg-ink text-surface text-[13.5px] font-bold hover:opacity-90 active:scale-[0.98] transition-all"
              >
                立即登录
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("register");
                  setAuthOpen(true);
                }}
                className="h-10 rounded-xl border border-line bg-bg-sunk text-ink text-[13.5px] font-bold hover:bg-bg-sunk/70 active:scale-[0.98] transition-all"
              >
                注册新账号
              </button>
            </div>
          </>
        )}
      </div>
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} initialMode={authMode} />
    </>
  );
}
