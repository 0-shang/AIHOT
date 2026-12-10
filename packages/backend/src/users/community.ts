import { sql } from "../db.ts";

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

export async function listComments(input: {
  targetType: "item" | "draft_sim";
  targetId: string;
  viewerUserId?: number | null;
}): Promise<CommentItem[]> {
  const viewerId = input.viewerUserId ?? 0;
  const rows = await sql<{
    id: number;
    target_type: "item" | "draft_sim";
    target_id: string;
    body: string;
    likes_count: number;
    created_at: Date;
    user_id: number;
    username: string;
    display_name: string;
    avatar_color: string;
    user_created_at: Date;
    liked_by_me: boolean;
  }[]>`
    SELECT c.id, c.target_type, c.target_id, c.body, c.likes_count, c.created_at,
           u.id AS user_id, u.username, u.display_name, u.avatar_color, u.created_at AS user_created_at,
           EXISTS (SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ${viewerId}) AS liked_by_me
    FROM comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.target_type = ${input.targetType}
      AND c.target_id = ${input.targetId}
      AND c.status = 'visible'
    ORDER BY c.created_at DESC
    LIMIT 100
  `;

  const nowMs = Date.now();
  return rows.map((r) => ({
    id: r.id,
    targetType: r.target_type,
    targetId: r.target_id,
    body: r.body,
    likesCount: r.likes_count,
    likedByMe: r.liked_by_me,
    isMine: viewerId > 0 && r.user_id === viewerId,
    createdAt: r.created_at.toISOString(),
    author: {
      id: r.user_id,
      username: r.username,
      displayName: r.display_name,
      avatarColor: r.avatar_color,
      joinedDays: Math.max(1, Math.floor((nowMs - r.user_created_at.getTime()) / 86400_000) + 1),
    },
  }));
}

export async function createComment(input: {
  userId: number;
  targetType: "item" | "draft_sim";
  targetId: string;
  body: string;
}): Promise<CommentItem> {
  const clean = input.body.trim();
  if (clean.length < 1 || clean.length > 500) {
    throw Object.assign(new Error("评论内容需在 1 到 500 字之间"), { statusCode: 400 });
  }

  const [inserted] = await sql<{ id: number; created_at: Date }[]>`
    INSERT INTO comments (target_type, target_id, user_id, body)
    VALUES (${input.targetType}, ${input.targetId}, ${input.userId}, ${clean})
    RETURNING id, created_at
  `;

  const [u] = await sql<{
    id: number;
    username: string;
    display_name: string;
    avatar_color: string;
    created_at: Date;
  }[]>`
    SELECT id, username, display_name, avatar_color, created_at FROM users WHERE id = ${input.userId}
  `;

  return {
    id: inserted!.id,
    targetType: input.targetType,
    targetId: input.targetId,
    body: clean,
    likesCount: 0,
    likedByMe: false,
    isMine: true,
    createdAt: inserted!.created_at.toISOString(),
    author: {
      id: u!.id,
      username: u!.username,
      displayName: u!.display_name,
      avatarColor: u!.avatar_color,
      joinedDays: Math.max(1, Math.floor((Date.now() - u!.created_at.getTime()) / 86400_000) + 1),
    },
  };
}

export async function toggleCommentLike(input: {
  userId: number;
  commentId: number;
}): Promise<{ liked: boolean; likesCount: number }> {
  return sql.begin(async (tx) => {
    const deleted = await tx<{ comment_id: number }[]>`
      DELETE FROM comment_likes
      WHERE comment_id = ${input.commentId} AND user_id = ${input.userId}
      RETURNING comment_id
    `;
    let liked = false;
    if (deleted.length === 0) {
      await tx`
        INSERT INTO comment_likes (comment_id, user_id)
        VALUES (${input.commentId}, ${input.userId})
        ON CONFLICT DO NOTHING
      `;
      liked = true;
    }
    const [updated] = await tx<{ likes_count: number }[]>`
      UPDATE comments
      SET likes_count = (SELECT count(*)::int FROM comment_likes WHERE comment_id = ${input.commentId})
      WHERE id = ${input.commentId}
      RETURNING likes_count
    `;
    return { liked, likesCount: updated?.likes_count ?? 0 };
  });
}

export async function deleteComment(input: { userId: number; commentId: number }): Promise<boolean> {
  const res = await sql<{ id: number }[]>`
    DELETE FROM comments WHERE id = ${input.commentId} AND user_id = ${input.userId} RETURNING id
  `;
  return res.length > 0;
}

export async function listDraftSaves(userId: number): Promise<DraftSaveItem[]> {
  const rows = await sql<{
    id: number;
    title: string;
    sim_seeds: string;
    summary: string | null;
    created_at: Date;
  }[]>`
    SELECT id, title, sim_seeds, summary, created_at
    FROM draft_saves
    WHERE user_id = ${userId}
    ORDER BY created_at DESC
    LIMIT 30
  `;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    simSeeds: r.sim_seeds,
    summary: r.summary,
    createdAt: r.created_at.toISOString(),
  }));
}

export async function createDraftSave(input: {
  userId: number;
  title: string;
  simSeeds: string;
  summary?: string | null;
}): Promise<DraftSaveItem> {
  const title = input.title.trim().slice(0, 80) || "2027 选秀模拟记录";
  const simSeeds = input.simSeeds.trim().slice(0, 120);
  if (!/^\d+(,\d+){10,19}$/.test(simSeeds)) {
    throw Object.assign(new Error("无效的选秀顺位序列"), { statusCode: 400 });
  }
  const summary = input.summary ? input.summary.trim().slice(0, 160) : null;

  const [row] = await sql<{
    id: number;
    title: string;
    sim_seeds: string;
    summary: string | null;
    created_at: Date;
  }[]>`
    INSERT INTO draft_saves (user_id, title, sim_seeds, summary)
    VALUES (${input.userId}, ${title}, ${simSeeds}, ${summary})
    RETURNING id, title, sim_seeds, summary, created_at
  `;

  // Keep latest 30 saves per user to protect VPS storage
  await sql`
    DELETE FROM draft_saves
    WHERE user_id = ${input.userId}
      AND id NOT IN (
        SELECT id FROM draft_saves WHERE user_id = ${input.userId} ORDER BY created_at DESC LIMIT 30
      )
  `;

  return {
    id: row!.id,
    title: row!.title,
    simSeeds: row!.sim_seeds,
    summary: row!.summary,
    createdAt: row!.created_at.toISOString(),
  };
}

export async function deleteDraftSave(input: { userId: number; saveId: number }): Promise<boolean> {
  const res = await sql<{ id: number }[]>`
    DELETE FROM draft_saves WHERE id = ${input.saveId} AND user_id = ${input.userId} RETURNING id
  `;
  return res.length > 0;
}

export interface GrowthMetrics {
  summary: {
    totalUsers: number;
    todayNewUsers: number;
    weekNewUsers: number;
    dau: number;
    wau: number;
    mau: number;
    retentionNextDayPct: number;
    totalComments: number;
    todayComments: number;
    totalLikes: number;
    totalDraftSaves: number;
  };
  dailySeries: Array<{
    date: string;
    newUsers: number;
    dau: number;
    comments: number;
    draftSaves: number;
  }>;
  recentUsers: Array<{
    id: number;
    username: string;
    displayName: string;
    avatarColor: string;
    createdAt: string;
    lastActiveAt: string | null;
    commentsCount: number;
    savesCount: number;
  }>;
  topDiscussed: Array<{
    targetType: string;
    targetId: string;
    title: string;
    commentsCount: number;
    likesSum: number;
  }>;
}

export async function loadGrowthMetrics(): Promise<GrowthMetrics> {
  const [counts] = await sql<{
    total_users: number;
    today_new: number;
    week_new: number;
    dau: number;
    wau: number;
    mau: number;
    total_comments: number;
    today_comments: number;
    total_likes: number;
    total_saves: number;
  }[]>`
    SELECT
      (SELECT count(*)::int FROM users) AS total_users,
      (SELECT count(*)::int FROM users WHERE (created_at AT TIME ZONE 'Asia/Shanghai')::date = (now() AT TIME ZONE 'Asia/Shanghai')::date) AS today_new,
      (SELECT count(*)::int FROM users WHERE created_at >= now() - interval '7 days') AS week_new,
      (SELECT count(*)::int FROM user_daily_active WHERE active_date = (now() AT TIME ZONE 'Asia/Shanghai')::date) AS dau,
      (SELECT count(DISTINCT user_id)::int FROM user_daily_active WHERE active_date >= (now() AT TIME ZONE 'Asia/Shanghai')::date - 6) AS wau,
      (SELECT count(DISTINCT user_id)::int FROM user_daily_active WHERE active_date >= (now() AT TIME ZONE 'Asia/Shanghai')::date - 29) AS mau,
      (SELECT count(*)::int FROM comments WHERE status = 'visible') AS total_comments,
      (SELECT count(*)::int FROM comments WHERE status = 'visible' AND (created_at AT TIME ZONE 'Asia/Shanghai')::date = (now() AT TIME ZONE 'Asia/Shanghai')::date) AS today_comments,
      (SELECT count(*)::int FROM comment_likes) AS total_likes,
      (SELECT count(*)::int FROM draft_saves) AS total_saves
  `;

  const [ret] = await sql<{ cohort: number; returned: number }[]>`
    SELECT
      count(*)::int AS cohort,
      count(*) FILTER (
        WHERE EXISTS (
          SELECT 1 FROM user_daily_active a
          WHERE a.user_id = u.id
            AND a.active_date > (u.created_at AT TIME ZONE 'Asia/Shanghai')::date
        )
      )::int AS returned
    FROM users u
    WHERE (u.created_at AT TIME ZONE 'Asia/Shanghai')::date < (now() AT TIME ZONE 'Asia/Shanghai')::date
      AND (u.created_at AT TIME ZONE 'Asia/Shanghai')::date >= (now() AT TIME ZONE 'Asia/Shanghai')::date - 30
  `;

  const dailySeries = await sql<{
    day: string;
    new_users: number;
    dau: number;
    comments: number;
    saves: number;
  }[]>`
    WITH days AS (
      SELECT generate_series(
        (now() AT TIME ZONE 'Asia/Shanghai')::date - 13,
        (now() AT TIME ZONE 'Asia/Shanghai')::date,
        interval '1 day'
      )::date AS d
    )
    SELECT
      to_char(days.d, 'MM-DD') AS day,
      (SELECT count(*)::int FROM users u WHERE (u.created_at AT TIME ZONE 'Asia/Shanghai')::date = days.d) AS new_users,
      (SELECT count(*)::int FROM user_daily_active a WHERE a.active_date = days.d) AS dau,
      (SELECT count(*)::int FROM comments c WHERE c.status = 'visible' AND (c.created_at AT TIME ZONE 'Asia/Shanghai')::date = days.d) AS comments,
      (SELECT count(*)::int FROM draft_saves s WHERE (s.created_at AT TIME ZONE 'Asia/Shanghai')::date = days.d) AS saves
    FROM days
    ORDER BY days.d ASC
  `;

  const recentUsers = await sql<{
    id: number;
    username: string;
    display_name: string;
    avatar_color: string;
    created_at: Date;
    last_active_at: Date | null;
    comments_count: number;
    saves_count: number;
  }[]>`
    SELECT u.id, u.username, u.display_name, u.avatar_color, u.created_at, u.last_active_at,
           (SELECT count(*)::int FROM comments c WHERE c.user_id = u.id AND c.status = 'visible') AS comments_count,
           (SELECT count(*)::int FROM draft_saves s WHERE s.user_id = u.id) AS saves_count
    FROM users u
    ORDER BY u.created_at DESC
    LIMIT 20
  `;

  const topDiscussed = await sql<{
    target_type: string;
    target_id: string;
    title: string | null;
    comments_count: number;
    likes_sum: number;
  }[]>`
    SELECT c.target_type, c.target_id,
           CASE WHEN c.target_type = 'draft_sim' THEN '2027 NBA 选秀乐透模拟'
                ELSE coalesce(p.title, c.target_id) END AS title,
           count(*)::int AS comments_count,
           coalesce(sum(c.likes_count), 0)::int AS likes_sum
    FROM comments c
    LEFT JOIN publications p ON c.target_type = 'item' AND p.article_id = c.target_id
    WHERE c.status = 'visible'
    GROUP BY c.target_type, c.target_id, p.title
    ORDER BY comments_count DESC, likes_sum DESC
    LIMIT 10
  `;

  const retentionNextDayPct = ret && ret.cohort > 0 ? Math.round((ret.returned / ret.cohort) * 100) : 0;

  return {
    summary: {
      totalUsers: counts?.total_users ?? 0,
      todayNewUsers: counts?.today_new ?? 0,
      weekNewUsers: counts?.week_new ?? 0,
      dau: counts?.dau ?? 0,
      wau: counts?.wau ?? 0,
      mau: counts?.mau ?? 0,
      retentionNextDayPct,
      totalComments: counts?.total_comments ?? 0,
      todayComments: counts?.today_comments ?? 0,
      totalLikes: counts?.total_likes ?? 0,
      totalDraftSaves: counts?.total_saves ?? 0,
    },
    dailySeries: dailySeries.map((d) => ({
      date: d.day,
      newUsers: d.new_users,
      dau: d.dau,
      comments: d.comments,
      draftSaves: d.saves,
    })),
    recentUsers: recentUsers.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      avatarColor: u.avatar_color,
      createdAt: u.created_at.toISOString(),
      lastActiveAt: u.last_active_at ? u.last_active_at.toISOString() : null,
      commentsCount: u.comments_count,
      savesCount: u.saves_count,
    })),
    topDiscussed: topDiscussed.map((t) => ({
      targetType: t.target_type,
      targetId: t.target_id,
      title: t.title || t.target_id,
      commentsCount: t.comments_count,
      likesSum: t.likes_sum,
    })),
  };
}
