import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ok, err, parseBody } from "@/lib/api-helpers";
import { requireRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Super-admin CRUD over the AI top-up packs (`ai_query_packs`).
 *
 * A plan's monthly allowance is a ceiling, and a user who hits it mid-month had
 * nothing to do but wait for the 1st. A pack sells them more replies at a price
 * set here rather than in code. Packs are independent of plans on purpose: the
 * same pack is buyable on Basic and on Pro.
 *
 * Run `npm run db:plan-customisation` once to create the table.
 */

type PackBody = {
  id?: number | string;
  slug?: string;
  label?: string;
  tagline?: string | null;
  queries?: number | string;
  priceInr?: number | string;
  mrpInr?: number | string | null;
  isActive?: boolean;
  sortOrder?: number | string;
};

const SLUG_RE = /^[a-z0-9-]{2,40}$/;
const MAX_QUERIES = 100_000;

function toInt(v: unknown): number | undefined {
  if (v === "" || v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : undefined;
}

function toMoney(v: unknown): number | undefined {
  if (v === "" || v == null) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 100) / 100;
}

/**
 * The "was" price an admin typed. Blank clears the sale.
 *
 * A number at or below the selling price is a slip rather than a discount, so
 * it is refused here instead of rendering a strike-through on a smaller figure.
 */
function toMrp(v: unknown, price: number | undefined): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const rounded = Math.round(n * 100) / 100;
  if (price != null && rounded <= price) return null;
  return rounded;
}

function trimOrNull(v: unknown, max: number): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

/** GET — every pack, inactive ones included, for the editor. */
export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin", "admin"]);
  if (!auth) return err("Forbidden", 403);

  try {
    const packs = await prisma.aiQueryPack.findMany({
      orderBy: [{ sortOrder: "asc" }, { queries: "asc" }],
    });
    return ok({
      packs: packs.map((p) => ({
        id: p.id,
        slug: p.slug,
        label: p.label,
        tagline: p.tagline,
        queries: p.queries,
        priceInr: Number(p.priceInr),
        mrpInr: p.mrpInr == null ? null : Number(p.mrpInr),
        isActive: p.isActive,
        sortOrder: p.sortOrder,
        updatedAt: p.updatedAt.toISOString(),
      })),
      migrated: true,
    });
  } catch {
    // Table missing — an empty editor with a hint beats a 500.
    return ok({ packs: [], migrated: false });
  }
}

/** POST — create a pack. */
export async function POST(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin"]);
  if (!auth) return err("Only a super-admin can create packs", 403);

  const body = await parseBody<PackBody>(req);

  const slug = String(body.slug ?? "").trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    return err("slug must be 2–40 chars, lowercase letters, digits or hyphens");
  }
  const label = String(body.label ?? "").trim();
  if (!label) return err("label is required");

  const queries = toInt(body.queries);
  if (!queries || queries < 1 || queries > MAX_QUERIES) {
    return err(`queries must be between 1 and ${MAX_QUERIES}`);
  }
  const price = toMoney(body.priceInr);
  if (price === undefined) return err("priceInr must be zero or more");

  try {
    const existing = await prisma.aiQueryPack.findUnique({ where: { slug } });
    if (existing) return err("A pack with that slug already exists", 409);

    const created = await prisma.aiQueryPack.create({
      data: {
        slug,
        label,
        tagline: trimOrNull(body.tagline, 200) ?? null,
        queries,
        priceInr: price,
        mrpInr: toMrp(body.mrpInr, price) ?? null,
        isActive: body.isActive ?? true,
        sortOrder: toInt(body.sortOrder) ?? 0,
      },
    });
    return ok({ created: true, id: created.id, slug: created.slug });
  } catch {
    return err("Could not create the pack — run `npm run db:plan-customisation` first", 500);
  }
}

/** PUT — update a pack by id. Only the fields present in the body change. */
export async function PUT(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin"]);
  if (!auth) return err("Only a super-admin can edit packs", 403);

  const body = await parseBody<PackBody>(req);
  const id = toInt(body.id);
  if (!id || id < 1) return err("id is required");

  const label = body.label === undefined ? undefined : String(body.label).trim();
  if (label !== undefined && !label) return err("label cannot be empty");

  const queries = toInt(body.queries);
  if (queries !== undefined && (queries < 1 || queries > MAX_QUERIES)) {
    return err(`queries must be between 1 and ${MAX_QUERIES}`);
  }
  const price = toMoney(body.priceInr);

  try {
    const pack = await prisma.aiQueryPack.findUnique({ where: { id } });
    if (!pack) return err("Pack not found", 404);

    /* Repricing changes the next sale, never a past one.
     *
     * Credits are added to the buyer's balance at purchase time, so a pack
     * edited today cannot retroactively change what someone already bought —
     * which is the behaviour we want, and the reason credits are a number on
     * the user rather than a join to this table. */
    const updated = await prisma.aiQueryPack.update({
      where: { id },
      data: {
        label,
        tagline: trimOrNull(body.tagline, 200),
        ...(queries !== undefined ? { queries } : {}),
        ...(price !== undefined ? { priceInr: price } : {}),
        ...(toMrp(body.mrpInr, price ?? Number(pack.priceInr)) !== undefined
          ? { mrpInr: toMrp(body.mrpInr, price ?? Number(pack.priceInr)) }
          : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: toInt(body.sortOrder) ?? 0 } : {}),
      },
    });
    return ok({ updated: true, id: updated.id, slug: updated.slug });
  } catch {
    return err("Could not update the pack — run `npm run db:plan-customisation` first", 500);
  }
}

/**
 * DELETE — remove a pack.
 *
 * Safe at any time: credits already bought live on the user, so deleting a pack
 * only takes it off the buy sheet. Switching `isActive` off is still the gentler
 * move if it might come back.
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireRole(req, ["super_admin"]);
  if (!auth) return err("Only a super-admin can delete packs", 403);

  const id = toInt(new URL(req.url).searchParams.get("id"));
  if (!id || id < 1) return err("id is required");

  try {
    const pack = await prisma.aiQueryPack.findUnique({ where: { id } });
    if (!pack) return err("Pack not found", 404);
    await prisma.aiQueryPack.delete({ where: { id } });
    return ok({ deleted: true, id });
  } catch {
    return err("Could not delete the pack", 500);
  }
}
