import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { FiHeart, FiMessageSquare, FiMessageCircle, FiArrowLeft } from "react-icons/fi";
import { prisma } from "@/lib/prisma";
import ProfileAvatar from "@/components/user/profile-avatar";
import { requireAuthToken } from "@/lib/auth";
import AuthGate from "@/components/auth-gate";
import { CheckCircle } from "@/components/advisor-ui/icons";
import FollowToggle from "@/components/FollowToggle";
import SubscribeButton from "@/components/subscribe-button";
import { marketPostAudienceWhere } from "@/lib/post-visibility";
import {
  professionalDetailsFromUnknown,
  professionalTypeLabel,
  registrationCaption,
} from "@/lib/professional-types";
import { computeAnalystPerformance } from "@/lib/trades";
import { can } from "@/lib/capabilities";
import MessageAdvisorButton from "./MessageAdvisorButton";
import AdvisorServicesList from "@/components/advisor-services-list";
import type { AdvisorServiceCard } from "@/components/subscribe-service-modal";
import { categoryLabel, yearlySavingsPct } from "@/lib/service-categories";
import { userOwnedServiceIds } from "@/lib/subscription-services";
import { hasActiveAdvisorAccess } from "@/lib/subscription-services-server";

export const dynamic = "force-dynamic";

const SENTIMENT_COLORS: Record<string, string> = {
  bullish: "#16a34a",
  bearish: "#dc2626",
  neutral: "#64748b",
};

function relTime(date: Date): string {
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString();
}

function formatINR(n: number) {
  return `₹${Number(n).toLocaleString("en-IN")}`;
}

export default async function PublicAdvisorProfile({ params }: { params: { id: string } }) {
  const token = cookies().get("access_token")?.value ?? null;
  const auth = await requireAuthToken(token);
  const isAuthed = Boolean(auth);

  const advisorUserId = Number(params.id);
  if (!Number.isFinite(advisorUserId)) notFound();

  const advisor = await prisma.user.findFirst({
    where: {
      id: advisorUserId,
      deletedAt: null,
    },
    select: {
      id: true,
      fullName: true,
      role: true,
      avatarUrl: true,
      createdAt: true,
      advisorProfile: {
        select: {
          sebiRegistrationNo: true,
          professionalType: true,
          verificationStatus: true,
          verificationDetails: true,
          experienceYears: true,
          bio: true,
          expertiseTags: true,
          profileImageUrl: true,
          verifiedAt: true,
        },
      },
    },
  });

  if (!advisor) notFound();

  const isApprovedAdvisor =
    advisor.role === "advisor" && advisor.advisorProfile?.verificationStatus === "approved";

  if (!isApprovedAdvisor || !advisor.advisorProfile) {
    const posts = await prisma.marketPost.findMany({
      where: {
        advisorUserId: advisor.id,
        deletedAt: null,
        complianceStatus: "approved",
        audience: "public",
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        title: true,
        content: true,
        createdAt: true,
        marketSymbol: true,
      },
    });

    return (
      <section>
        <Link href="/user/feed" className="user-page-back-link" style={{ marginBottom: 16 }}>
          <span className="user-page-back-icon"><FiArrowLeft size={14} /></span>
          Back to feed
        </Link>
        <article className="card" style={{ padding: 24 }}>
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <ProfileAvatar
              src={advisor.avatarUrl}
              name={advisor.fullName}
              size={56}
              radius={14}
              fontSize={18}
            />
            <div>
              <h1 className="page-title" style={{ margin: 0 }}>{advisor.fullName}</h1>
              <p className="page-subtitle" style={{ margin: "4px 0 0" }}>
                Member since {advisor.createdAt.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
              </p>
            </div>
          </div>
        </article>
        <h2 style={{ margin: "22px 0 12px", fontSize: 16, fontWeight: 700 }}>Posts</h2>
        {posts.length === 0 ? (
          <p style={{ color: "var(--text-muted)", fontSize: 14 }}>No public posts yet.</p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {posts.map((post) => (
              <Link
                key={post.id}
                href={`/user/markets/${post.id}?from=feed`}
                className="card"
                style={{ padding: 16, textDecoration: "none", color: "inherit" }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{post.title}</div>
                <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 13 }}>
                  {post.marketSymbol ? `${post.marketSymbol} · ` : ""}
                  {post.content.slice(0, 160)}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    );
  }

  const professionalType = advisor.advisorProfile.professionalType;
  const professionalDetails = professionalDetailsFromUnknown(advisor.advisorProfile.verificationDetails);
  // Chart: Paid subscriptions ❌ for listed companies (and creators / brokers).
  const offersSubscriptions = can(professionalType, "monetize.paid_subscription");
  const offersCourses = can(professionalType, "course.sell");
  const offersTradeStats = can(professionalType, "post.entry_target_sl");

  // Current user's follow state for this advisor
  const isFollowing = auth
    ? Boolean(
        await prisma.userFollow.findUnique({
          where: {
            followerUserId_followingUserId: {
              followerUserId: auth.userId,
              followingUserId: advisorUserId,
            },
          },
        }),
      )
    : false;

  const serviceRows = offersSubscriptions
    ? await prisma.subscriptionService.findMany({
        where: { advisorUserId, isActive: true, paused: false },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        include: {
          _count: {
            select: {
              subscriptions: {
                where: { status: "active", OR: [{ endDate: null }, { endDate: { gt: new Date() } }] },
              },
            },
          },
        },
      })
    : [];

  const ownedServiceIds = auth
    ? await userOwnedServiceIds(auth.userId, advisorUserId)
    : new Set<number>();

  const serviceCards: AdvisorServiceCard[] = serviceRows.map((s) => {
    const monthly = Number(s.price);
    const yearly = s.yearlyPrice != null ? Number(s.yearlyPrice) : monthly * 12;
    return {
      id: s.id,
      name: s.name,
      categoryLabel: categoryLabel(s.category),
      description: s.description ?? "",
      monthlyPrice: monthly,
      yearlyPrice: yearly,
      yearlySavingsPct: yearlySavingsPct(monthly, s.yearlyPrice != null ? yearly : null),
      offerFreeTrial: s.hasTrial,
      subscriberCount: s._count.subscriptions,
      isSubscribed: ownedServiceIds.has(s.id),
      canSubscribe: !ownedServiceIds.has(s.id),
    };
  });

  const hasServices = serviceCards.length > 0;
  const isSubscribed = auth ? await hasActiveAdvisorAccess(auth.userId, advisorUserId) : false;

  const thirty = new Date();
  thirty.setDate(thirty.getDate() - 30);

  // Hide subscriber-only / specific-people posts the viewer isn't allowed to see.
  const audienceWhere = await marketPostAudienceWhere(auth?.userId ?? null);

  const [posts, latestMetrics, subscriberCount, courses] = await Promise.all([
    prisma.marketPost.findMany({
      where: {
        advisorUserId,
        complianceStatus: "approved",
        deletedAt: null,
        ...audienceWhere,
      },
      orderBy: { publishedAt: "desc" },
      take: 12,
      include: {
        _count: { select: { reactions: true, comments: true } },
      },
    }),
    prisma.advisorMetricDaily.findFirst({
      where: { advisorUserId },
      orderBy: { day: "desc" },
    }),
    prisma.subscription.count({ where: { advisorUserId, status: "active" } }),
    prisma.course.findMany({
      where: {
        advisorUserId,
        isPublished: true,
        deletedAt: null,
        complianceStatus: "approved",
      },
      orderBy: { createdAt: "desc" },
      take: 4,
      include: { _count: { select: { enrollments: true } } },
    }),
  ]);

  const accuracy = latestMetrics?.accuracyPct ? Number(latestMetrics.accuracyPct) : 0;

  // Analyst trade performance (Trades Phase 3) — computed from this advisor's
  // trades (posts with entry/target/SL). Cancelled/drafts excluded from win rate.
  const perfRows = await prisma.marketPost.findMany({
    where: {
      advisorUserId,
      deletedAt: null,
      OR: [
        { entryPriceMin: { not: null } },
        { targetPrice: { not: null } },
        { stopLossPrice: { not: null } },
      ],
    },
    select: {
      tradeStatus: true,
      exitReturnPct: true,
      entryPriceMin: true,
      entryPriceMax: true,
      targetPrice: true,
      stopLossPrice: true,
      sentiment: true,
    },
  });
  const performance = computeAnalystPerformance(
    perfRows.map((r) => ({
      tradeStatus: r.tradeStatus,
      exitReturnPct: r.exitReturnPct != null ? Number(r.exitReturnPct) : null,
      entryPriceMin: r.entryPriceMin != null ? Number(r.entryPriceMin) : null,
      entryPriceMax: r.entryPriceMax != null ? Number(r.entryPriceMax) : null,
      targetPrice: r.targetPrice != null ? Number(r.targetPrice) : null,
      stopLossPrice: r.stopLossPrice != null ? Number(r.stopLossPrice) : null,
      sentiment: r.sentiment,
    })),
  );

  return (
    <section>
      <Link href="/user/advisors" className="user-page-back-link">
        <span className="user-page-back-icon">
          <FiArrowLeft size={14} />
        </span>
        All Finance Professionals
      </Link>

      {/* Hero */}
      <article
        style={{
          background: "linear-gradient(135deg, #0f172a, #064e3b)",
          color: "#fff",
          borderRadius: 18,
          padding: 28,
          marginBottom: 16,
        }}
      >
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <ProfileAvatar
            src={advisor.advisorProfile.profileImageUrl}
            name={advisor.fullName}
            size={80}
            radius={18}
            fontSize={28}
            style={{ border: "2px solid rgba(255,255,255,0.18)" }}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1
              style={{
                margin: 0,
                fontSize: 28,
                fontWeight: 600,
                letterSpacing: -0.6,
                display: "flex",
                gap: 8,
                alignItems: "center",
              }}
            >
              {advisor.fullName}
              <CheckCircle size={18} style={{ color: "#a7f3d0" }} />
            </h1>
            <span
              style={{
                display: "inline-block",
                margin: "8px 0 0",
                padding: "3px 12px",
                borderRadius: 999,
                background: "rgba(255,255,255,0.15)",
                color: "#fff",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {professionalTypeLabel(advisor.advisorProfile.professionalType)}
            </span>
            <p
              style={{
                margin: "4px 0 12px",
                fontSize: 13,
                color: "rgba(255,255,255,0.75)",
                fontFamily: "monospace",
              }}
            >
              {professionalType === "finance_creator"
                ? "Social profile links submitted"
                : `${registrationCaption(professionalType, professionalDetails)} ${advisor.advisorProfile.sebiRegistrationNo}`}{" "}
              ·{" "}
              {advisor.advisorProfile.experienceYears
                ? `${advisor.advisorProfile.experienceYears}y experience`
                : "Experience —"}
            </p>
            {advisor.advisorProfile.bio && (
              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  color: "rgba(255,255,255,0.85)",
                  lineHeight: 1.55,
                  maxWidth: 700,
                }}
              >
                {advisor.advisorProfile.bio}
              </p>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {isAuthed ? (
              <>
                <FollowToggle
                  advisorId={advisorUserId}
                  initialFollowing={isFollowing}
                  size="lg"
                />
                <MessageAdvisorButton
                  advisorId={advisorUserId}
                  isFollowing={isFollowing}
                  isSubscribed={isSubscribed}
                  allowsSubscribe={offersSubscriptions && hasServices}
                  services={serviceCards}
                />
                {offersSubscriptions && hasServices ? (
                  <SubscribeButton
                    advisorId={advisorUserId}
                    initialSubscribed={isSubscribed}
                    services={serviceCards}
                  />
                ) : null}
              </>
            ) : (
              <AuthGate
                isAuthenticated={false}
                promptTitle="Sign in to follow"
                promptDescription="Follow this profile to get their latest updates in your feed."
              >
                <button
                  type="button"
                  style={{
                    padding: "12px 22px",
                    borderRadius: 12,
                    background: "rgba(255,255,255,0.95)",
                    color: "#064e3b",
                    fontWeight: 600,
                    fontSize: 14,
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  {offersSubscriptions ? "Follow + Subscribe" : "Follow"}
                </button>
              </AuthGate>
            )}
          </div>
        </div>

        {(advisor.advisorProfile.expertiseTags?.length ?? 0) > 0 && (
          <div
            style={{
              display: "flex",
              gap: 6,
              flexWrap: "wrap",
              marginTop: 16,
              paddingTop: 16,
              borderTop: "1px solid rgba(255,255,255,0.15)",
            }}
          >
            {advisor.advisorProfile.expertiseTags.map((tag) => (
              <span
                key={tag}
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.12)",
                  color: "#a7f3d0",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </article>

      {/* Stats strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: offersSubscriptions ? "repeat(4, 1fr)" : "repeat(3, 1fr)",
          gap: 12,
          marginBottom: 20,
        }}
      >
        {[
          ...(offersSubscriptions
            ? [{ label: "Active Subscribers", value: subscriberCount.toLocaleString(), color: "#0ea5e9" }]
            : []),
          {
            label: offersTradeStats ? "Win Rate" : "Posts",
            value: offersTradeStats
              ? performance.winRatePct != null
                ? `${performance.winRatePct.toFixed(0)}%`
                : "—"
              : posts.length.toLocaleString(),
            color: "#16a34a",
          },
          {
            label: offersTradeStats ? "Total Trades" : "Experience",
            value: offersTradeStats
              ? performance.total.toLocaleString()
              : advisor.advisorProfile.experienceYears
                ? `${advisor.advisorProfile.experienceYears}y`
                : "—",
            color: "#7c3aed",
          },
          {
            label: "Member Since",
            value: advisor.createdAt.toLocaleDateString("en-US", {
              month: "long",
              year: "numeric",
            }),
            color: "var(--text-muted)",
          },
        ].map((s) => (
          <article
            key={s.label}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 16,
            }}
          >
            <p style={{ margin: 0, fontSize: 11, color: "var(--text-muted)", fontWeight: 500, marginBottom: 6 }}>
              {s.label}
            </p>
            <p style={{ margin: 0, fontSize: 20, fontWeight: 600, color: s.color, letterSpacing: -0.5 }}>
              {s.value}
            </p>
          </article>
        ))}
      </div>

      {/* Analyst track record (Trades Phase 3) — SEBI analysts only per matrix */}
      {offersTradeStats && performance.total > 0 && (
        <article
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 14,
            padding: 18,
            marginBottom: 20,
          }}
        >
          <h3 style={{ margin: "0 0 14px", fontSize: 14, fontWeight: 700, color: "var(--text)" }}>
            Track Record
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: 12 }}>
            {[
              { label: "Winning", value: performance.winning, color: "#16a34a" },
              { label: "Losing", value: performance.losing, color: "#dc2626" },
              { label: "Open", value: performance.open, color: "#f59e0b" },
              { label: "Cancelled", value: performance.cancelled, color: "var(--text-muted)" },
              {
                label: "Avg Return",
                value:
                  performance.avgReturnPct != null
                    ? `${performance.avgReturnPct >= 0 ? "+" : ""}${performance.avgReturnPct.toFixed(1)}%`
                    : "—",
                color: (performance.avgReturnPct ?? 0) >= 0 ? "#16a34a" : "#dc2626",
              },
            ].map((s) => (
              <div key={s.label} style={{ background: "var(--surface-2)", borderRadius: 10, padding: "10px 12px" }}>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 3 }}>{s.label}</div>
                <div style={{ fontSize: 17, fontWeight: 700, color: s.color }}>{s.value}</div>
              </div>
            ))}
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 11, color: "var(--text-muted)" }}>
            Win rate and returns are computed from closed trades. Cancelled trades don&apos;t count
            toward win rate.
          </p>
        </article>
      )}

      {offersSubscriptions ? (
        <AdvisorServicesList services={serviceCards} advisorName={advisor.fullName} />
      ) : null}

      {/* Posts feed */}
      <h2 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 600, color: "var(--text)" }}>
        Recent Sentiment ({posts.length})
      </h2>

      <div style={{ display: "grid", gap: 12, marginBottom: 24 }}>
        {posts.length === 0 ? (
          <article
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 14,
              padding: 32,
              textAlign: "center",
              color: "var(--text-muted)",
            }}
          >
            No public posts yet.
          </article>
        ) : (
          posts.map((post) => {
            const sColor = SENTIMENT_COLORS[post.sentiment];
            return (
              <Link
                key={post.id}
                href={`/user/markets/${post.id}?from=advisor`}
                style={{ textDecoration: "none", color: "inherit" }}
              >
                <article
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: 14,
                    padding: 18,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      marginBottom: 8,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        padding: "3px 10px",
                        borderRadius: 999,
                        background: `${sColor}1a`,
                        color: sColor,
                        fontSize: 10,
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: 0.5,
                      }}
                    >
                      {post.sentiment}
                    </span>
                    {post.marketSymbol && (
                      <span
                        style={{
                          padding: "3px 10px",
                          borderRadius: 999,
                          background: "var(--surface-2)",
                          fontSize: 10,
                          fontWeight: 700,
                          color: "var(--text)",
                        }}
                      >
                        {post.marketSymbol}
                      </span>
                    )}
                    <span style={{ fontSize: 11, color: "var(--text-muted)", marginLeft: "auto" }}>
                      {post.publishedAt ? relTime(post.publishedAt) : relTime(post.createdAt)}
                    </span>
                  </div>
                  <h3 style={{ margin: "0 0 6px", fontSize: 15, fontWeight: 700, color: "var(--text)" }}>
                    {post.title}
                  </h3>
                  <p
                    style={{
                      margin: 0,
                      fontSize: 13,
                      color: "var(--text)",
                      lineHeight: 1.5,
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {post.content}
                  </p>
                  <div
                    style={{ display: "flex", gap: 16, marginTop: 10, fontSize: 11, color: "var(--text-muted)" }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><FiHeart size={11} /> {post._count.reactions}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><FiMessageSquare size={11} /> {post._count.comments}</span>
                  </div>
                </article>
              </Link>
            );
          })
        )}
      </div>

      {/* Courses — chart: listed companies ❌ sell courses */}
      {offersCourses && courses.length > 0 && (
        <>
          <h2 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 600, color: "var(--text)" }}>
            Courses ({courses.length})
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
              gap: 12,
            }}
          >
            {courses.map((c) => (
              <article
                key={c.id}
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: 14,
                  padding: 18,
                }}
              >
                <h3
                  style={{
                    margin: "0 0 6px",
                    fontSize: 14,
                    fontWeight: 700,
                    color: "var(--text)",
                  }}
                >
                  {c.title}
                </h3>
                <p
                  style={{
                    margin: "0 0 12px",
                    fontSize: 12,
                    color: "var(--text-muted)",
                    lineHeight: 1.5,
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  {c.description}
                </p>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ fontSize: 16, fontWeight: 600, color: "#0ea5e9" }}>
                    {Number(c.price) > 0 ? formatINR(Number(c.price)) : "Free"}
                  </span>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {c._count.enrollments} enrolled
                  </span>
                </div>
                <AuthGate
                  isAuthenticated={isAuthed}
                  promptTitle="Sign in to enroll"
                  promptDescription="Sign up to enroll in courses and track your learning."
                >
                  <button
                    type="button"
                    style={{
                      width: "100%",
                      marginTop: 10,
                      padding: "8px 14px",
                      borderRadius: 8,
                      background: "rgba(14,165,233,0.08)",
                      color: "#0ea5e9",
                      fontSize: 12,
                      fontWeight: 700,
                      border: "none",
                      cursor: "pointer",
                    }}
                  >
                    Enroll
                  </button>
                </AuthGate>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
