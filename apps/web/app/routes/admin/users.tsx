import type { Route } from "./+types/users";
import { useLoaderData } from "react-router";
import { adminGet } from "../../lib/admin.server";

interface UsersData {
  totalUsers: number;
  rows: Array<{ id: number; username: string; created_at: string }>;
}

export async function loader({ request }: Route.LoaderArgs) {
  return adminGet<UsersData>(request, "/api/admin/users");
}

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function AdminUsersPage() {
  const { totalUsers, rows } = useLoaderData<typeof loader>();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">注册用户</h1>
          <p className="text-[13px] text-ink-3 mt-1">当前共有 {totalUsers} 位注册用户（最多显示最近 100 位）</p>
        </div>
      </div>

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-line-soft bg-bg text-ink-3">
              <tr>
                <th className="px-4 py-3 font-medium">ID</th>
                <th className="px-4 py-3 font-medium">用户名</th>
                <th className="px-4 py-3 font-medium">注册时间（北京时间）</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-ink-4">
                    暂无注册用户
                  </td>
                </tr>
              ) : (
                rows.map((u) => (
                  <tr key={u.id} className="hover:bg-bg/60">
                    <td className="px-4 py-2.5 mono text-ink-4">{u.id}</td>
                    <td className="px-4 py-2.5 font-medium text-ink">{u.username}</td>
                    <td className="px-4 py-2.5 mono text-ink-3">{formatTime(u.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
