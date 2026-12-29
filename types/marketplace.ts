import { normalizeFranchise } from "@/lib/franchises";

export type CardStatus = "DRAFT" | "AVAILABLE" | "PENDING" | "SOLD";
export type ProductType = "CARD" | "SEALED" | "MYSTERY";
export type OfferStatus =
  | "PENDING"
  | "COUNTERED"
  | "ACCEPTED"
  | "DECLINED"
  | "BUYER_DECLINED"
  | "EXPIRED"
  | "SUPERSEDED"
  | "FULFILLED";
export type QueueStatus = "WAITING" | "PROMOTED" | "CANCELLED";
export type DisputeStatus = "OPEN" | "SELLER_RESPONDED" | "UNDER_REVIEW" | "RESOLVED_REFUND" | "RESOLVED_DISMISSED";
export type DisputeReason = "ITEM_NOT_RECEIVED" | "NOT_AS_DESCRIBED" | "DAMAGED_IN_TRANSIT" | "OTHER";
export type DisputeEvidenceUploaderRole = "BUYER" | "ADMIN";
export type NotificationType =
  | "offer_received"
  | "offer_countered"
  | "offer_accepted"
  | "offer_declined"
  | "offer_expired"
  | "card_claimed"
  | "queue_promoted"
  | "claim_shipped"
  | "wanted_card_fulfilled"
  | "wanted_card_closed"
  | "ship_requested"
  | "payment_confirmed"
  | "listing_cancelled"
  | "dispute_opened"
  | "dispute_withdrawn"
  | "dispute_response"
  | "dispute_under_review"
  | "dispute_resolved"
  | "claim_cancelled_by_buyer"
  | "review_received"
  | "live_sale_assigned"
  | "tracker_proof_submitted"
  | "tracker_proof_confirmed"
  | "tracker_proof_rejected"
  | "wishlist_added"
  | "tracker_invoice_ready"
  | "payment_reminder";

export interface CardItem {
  id: string;
  title: string;
  setName: string;
  price: number;
  /** The admin-set listing price, independent of `price` - see supabase/schema.sql for why. */
  listPrice: number;
  conditionGrade: string; // e.g. 'PSA 10', 'BGS 9.5', 'Raw NM'
  rarity: string; // fixed dropdown vocabulary - see lib/rarity.ts
  /** Pokemon TCG energy type (see lib/pokemonType.ts) - null for every non-Pokemon card. */
  pokemonType: string | null;
  /** 'CARD' (default) or 'SEALED' (booster box/pack, ETB, bundle) - see lib/sealedType.ts. conditionGrade/rarity above still hold fixed placeholder values for a sealed row; never display them directly. */
  productType: ProductType;
  sealedType: string | null;
  images: string[];
  sellerHandle: string;
  sellerMessenger: string; // m.me username used for the Claim Dibs redirect
  status: CardStatus;
  /** Total units ever listed (admin-editable). */
  quantity: number;
  /** Units not yet claimed by anyone - see card_claims for who holds the rest. */
  quantityAvailable: number;
  isFlashSale: boolean;
  /** Whether buyers can Make Offer on this listing - admin-set per card, defaults to true. */
  isNegotiable: boolean;
  /** Whether a buyer can ask to pay this in 2-4 weekly installments (the seller approves each plan) - see supabase/migration_marketplace_installments.sql. */
  allowInstallments: boolean;
  /** When the seller pinned this listing to the top of their shop, or null when it is not pinned. */
  pinnedAt: number | null;
  adminId: string | null;
  franchise: string | null; // slug, e.g. 'pokemon', 'one-piece' - see lib/franchises.ts
  createdAt: number;
  /** The offer currently holding this card exclusively for one buyer, or null - see migration_offer_hold.sql. */
  holdingOfferId: string | null;
  /** When the hold auto-expires back to available - null while PENDING but not yet held, and also null (indefinite, no auto-expiry) once the seller has countered or accepted, since only the initial 1-hour response window has a clock. */
  heldUntil: number | null;
}

export type ClaimStatus = "PENDING" | "SOLD" | "CANCELLED";

/** Chosen per card at Add to Cart, not once per order - see supabase/schema.sql's card_claims/dibs_queue tables. */
export type FulfillmentMethod = "SHIP" | "STASH";

/** Chosen per card at Add to Cart, same as FulfillmentMethod - COD only offered when the seller has opted in (SellerProfile.codEnabled). */
export type PaymentMethod = "PREPAID" | "COD";

/** One buyer's claim on some quantity of a card's stock - see supabase/schema.sql's card_claims table. */
export interface CardClaim {
  id: string;
  cardId: string;
  orderId: string | null;
  buyerHandle: string;
  buyerId: string | null;
  quantity: number;
  unitPrice: number;
  status: ClaimStatus;
  claimedAt: number;
  confirmedAt: number | null;
  shipped: boolean;
  /** Buyer-set via mark_claim_received() - the final stage of the My Dibs order tracker, ahead of leaving a review. */
  receivedAt: number | null;
  fulfillmentMethod: FulfillmentMethod;
  paymentMethod: PaymentMethod;
  /** Set when this claim was purchased through an accepted offer instead of the card's listed price - see offers.agreed_amount. */
  offerId: string | null;
  /** Buyer-set via requestShipping() (app/account/actions.ts) on a paid, stashed, not-yet-shipped claim - "please ship this now" instead of holding it. One-time; null until requested. */
  shipRequestedAt: number | null;
  /** Which numbered pack of a Fun Mystery Pack this claim took, or null for any other product. */
  packNumber: number | null;
}

export interface CardClaimRow {
  id: string;
  card_id: string;
  order_id: string | null;
  buyer_handle: string;
  buyer_id: string | null;
  quantity: number;
  unit_price: number;
  status: ClaimStatus;
  claimed_at: string;
  confirmed_at: string | null;
  shipped: boolean;
  received_at: string | null;
  fulfillment_method: FulfillmentMethod;
  payment_method: PaymentMethod;
  offer_id: string | null;
  ship_requested_at: string | null;
  pack_number?: number | null;
}

export function cardClaimFromRow(row: CardClaimRow): CardClaim {
  return {
    id: row.id,
    cardId: row.card_id,
    orderId: row.order_id,
    buyerHandle: row.buyer_handle,
    buyerId: row.buyer_id,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    status: row.status,
    claimedAt: new Date(row.claimed_at).getTime(),
    confirmedAt: row.confirmed_at ? new Date(row.confirmed_at).getTime() : null,
    shipped: row.shipped,
    receivedAt: row.received_at ? new Date(row.received_at).getTime() : null,
    shipRequestedAt: row.ship_requested_at ? new Date(row.ship_requested_at).getTime() : null,
    fulfillmentMethod: row.fulfillment_method,
    paymentMethod: row.payment_method,
    offerId: row.offer_id,
    packNumber: row.pack_number ?? null,
  };
}

export interface Order {
  id: string;
  buyerHandle: string;
  buyerId: string | null;
  totalAmount: number;
  createdAt: number;
}

export interface OrderRow {
  id: string;
  buyer_handle: string;
  buyer_id: string | null;
  total_amount: number;
  created_at: string;
}

export function orderFromRow(row: OrderRow): Order {
  return {
    id: row.id,
    buyerHandle: row.buyer_handle,
    buyerId: row.buyer_id,
    totalAmount: row.total_amount,
    createdAt: new Date(row.created_at).getTime(),
  };
}

export type PlaceOrderItemResult = "claimed" | "queued" | "not_found" | "offer_stock_unavailable" | "card_on_hold" | "pack_taken" | "pack_invalid";

export interface PlaceOrderItem {
  cardId: string;
  title?: string;
  result: PlaceOrderItemResult;
  price?: number;
  quantity?: number;
  position?: number;
  packNumber?: number;
}

export interface PlaceOrderCartItem {
  cardId: string;
  quantity: number;
  fulfillmentMethod: FulfillmentMethod;
  paymentMethod: PaymentMethod;
  /** Set when this item is being purchased at a negotiated price via an accepted offer - see offers.agreed_amount. */
  offerId?: string | null;
  /** Fun Mystery Pack only: the numbered pack the buyer picked. */
  packNumber?: number | null;
}

export interface PlaceOrderResult {
  orderId: string | null;
  total: number;
  items: PlaceOrderItem[];
}

export interface CardOffer {
  id: string;
  cardId: string;
  buyerHandle: string;
  buyerId: string | null;
  offeredAmount: number;
  note?: string | null;
  status: OfferStatus;
  /** Admin's counter price - set once status is COUNTERED. */
  counterAmount: number | null;
  /** The final agreed price, spendable via place_order - set once status is ACCEPTED. */
  agreedAmount: number | null;
  createdAt: number;
}

export interface QueueEntry {
  id: string;
  cardId: string;
  buyerHandle: string;
  buyerId: string | null;
  requestedQuantity: number;
  fulfillmentMethod: FulfillmentMethod;
  paymentMethod: PaymentMethod;
  status: QueueStatus;
  /** The price in effect when this buyer joined the queue - what they'll actually be charged if promoted, regardless of what the card's price has since become. Null for queue entries that predate this column. */
  lockedPrice: number | null;
  createdAt: number;
}

export interface DynamicLogoProps {
  src?: string;
  alt?: string;
  className?: string;
  size?: "sm" | "lg";
  /** Suppresses the wordmark text, leaving just the mark - used by the compact mobile header row, where the full "Hunt by Card Union / Marketplace" text is too wide to coexist with a usable search input at 320px. */
  iconOnly?: boolean;
}

export interface Dispute {
  id: string;
  cardId: string;
  claimId: string | null;
  orderId: string | null;
  buyerId: string;
  sellerAdminId: string | null;
  reason: DisputeReason;
  description: string;
  status: DisputeStatus;
  resolutionNote: string | null;
  resolvedBy: string | null;
  resolvedAt: number | null;
  createdAt: number;
}

export interface DisputeRow {
  id: string;
  card_id: string;
  claim_id: string | null;
  order_id: string | null;
  buyer_id: string;
  seller_admin_id: string | null;
  reason: DisputeReason;
  description: string;
  status: DisputeStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

export function disputeFromRow(row: DisputeRow): Dispute {
  return {
    id: row.id,
    cardId: row.card_id,
    claimId: row.claim_id,
    orderId: row.order_id,
    buyerId: row.buyer_id,
    sellerAdminId: row.seller_admin_id,
    reason: row.reason,
    description: row.description,
    status: row.status,
    resolutionNote: row.resolution_note,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at ? new Date(row.resolved_at).getTime() : null,
    createdAt: new Date(row.created_at).getTime(),
  };
}

export interface DisputeEvidenceItem {
  id: string;
  disputeId: string;
  uploadedBy: string;
  uploaderRole: DisputeEvidenceUploaderRole;
  storagePath: string | null;
  fileName: string | null;
  contentType: string | null;
  note: string | null;
  createdAt: number;
  /** Populated only at render time (short-lived signed URL) - not part of the raw DB row. */
  signedUrl?: string | null;
}

export interface DisputeEvidenceRow {
  id: string;
  dispute_id: string;
  uploaded_by: string;
  uploader_role: DisputeEvidenceUploaderRole;
  storage_path: string | null;
  file_name: string | null;
  content_type: string | null;
  note: string | null;
  created_at: string;
}

export function disputeEvidenceFromRow(row: DisputeEvidenceRow): DisputeEvidenceItem {
  return {
    id: row.id,
    disputeId: row.dispute_id,
    uploadedBy: row.uploaded_by,
    uploaderRole: row.uploader_role,
    storagePath: row.storage_path,
    fileName: row.file_name,
    contentType: row.content_type,
    note: row.note,
    createdAt: new Date(row.created_at).getTime(),
  };
}

/** A buyer's rating + optional comment on one specific purchase (card_claims row) - public, shown on the seller's profile. */
export interface Review {
  id: string;
  claimId: string;
  cardId: string;
  sellerAdminId: string | null;
  buyerId: string;
  buyerHandle: string;
  rating: number;
  comment: string | null;
  createdAt: number;
}

export interface ReviewRow {
  id: string;
  claim_id: string;
  card_id: string;
  seller_admin_id: string | null;
  buyer_id: string;
  buyer_handle: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export function reviewFromRow(row: ReviewRow): Review {
  return {
    id: row.id,
    claimId: row.claim_id,
    cardId: row.card_id,
    sellerAdminId: row.seller_admin_id,
    buyerId: row.buyer_id,
    buyerHandle: row.buyer_handle,
    rating: row.rating,
    comment: row.comment,
    createdAt: new Date(row.created_at).getTime(),
  };
}

export interface SellerProfile {
  adminId: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  tags: string[];
  facebookUrl: string | null;
  instagramUrl: string | null;
  messengerUsername: string | null;
  /** TikTok username (no @) buyers can message the shop through, or null. */
  tiktokUsername: string | null;
  /** GCash/bank QR image - shown to a buyer on the order confirmation screen. */
  paymentQrUrl: string | null;
  /** Cash on Delivery opt-in - when true, codWeekday (0=Sun..6=Sat) is the seller's fixed weekly COD shipping day. */
  codEnabled: boolean;
  codWeekday: number | null;
  priceReviewedAt: number;
  /** Seconds each card shows for in Live Mode on this seller's storefront - seller-controlled, 1-30. */
  liveModeSeconds: number;
  /** How long a new offer holds the card exclusively before auto-expiring if unanswered - seller-controlled, 1-168 hours (default 24). See migration_offer_hold_per_seller.sql. */
  offerHoldHours: number;
  createdAt: number;
}

export interface SellerProfileRow {
  admin_id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  tags: string[];
  facebook_url: string | null;
  instagram_url: string | null;
  messenger_username: string | null;
  /** Added by migration_seller_tiktok.sql - absent until it has been run. */
  tiktok_username?: string | null;
  payment_qr_url: string | null;
  cod_enabled: boolean;
  cod_weekday: number | null;
  price_reviewed_at: string;
  live_mode_seconds: number;
  offer_hold_hours: number;
  created_at: string;
}

export function sellerProfileFromRow(row: SellerProfileRow): SellerProfile {
  return {
    adminId: row.admin_id,
    handle: row.handle,
    displayName: row.display_name,
    bio: row.bio,
    avatarUrl: row.avatar_url,
    tags: row.tags ?? [],
    facebookUrl: row.facebook_url,
    instagramUrl: row.instagram_url,
    messengerUsername: row.messenger_username,
    tiktokUsername: row.tiktok_username ?? null,
    paymentQrUrl: row.payment_qr_url,
    codEnabled: row.cod_enabled,
    codWeekday: row.cod_weekday,
    priceReviewedAt: new Date(row.price_reviewed_at).getTime(),
    liveModeSeconds: row.live_mode_seconds,
    offerHoldHours: row.offer_hold_hours,
    createdAt: new Date(row.created_at).getTime(),
  };
}

/** Raw snake_case row shape as returned by Supabase (Postgres). */
export interface CardRow {
  id: string;
  title: string;
  set_name: string;
  price: number;
  list_price: number;
  condition_grade: string;
  rarity: string;
  pokemon_type: string | null;
  product_type: ProductType;
  sealed_type: string | null;
  images: string[];
  seller_handle: string;
  seller_messenger: string;
  status: CardStatus;
  quantity: number;
  quantity_available: number;
  is_flash_sale: boolean;
  is_negotiable: boolean;
  /** Absent until migration_marketplace_installments.sql has been run. */
  allow_installments?: boolean;
  /** Absent until migration_pin_listing.sql has been run. */
  pinned_at?: string | null;
  admin_id: string | null;
  franchise: string | null;
  created_at: string;
  holding_offer_id: string | null;
  held_until: string | null;
}

export interface OfferRow {
  id: string;
  card_id: string;
  buyer_handle: string;
  buyer_id: string | null;
  offered_amount: number;
  note: string | null;
  status: OfferStatus;
  counter_amount: number | null;
  agreed_amount: number | null;
  created_at: string;
}

export interface QueueEntryRow {
  id: string;
  card_id: string;
  buyer_handle: string;
  buyer_id: string | null;
  requested_quantity: number;
  fulfillment_method: FulfillmentMethod;
  payment_method: PaymentMethod;
  status: QueueStatus;
  locked_price: number | null;
  created_at: string;
}

export function cardFromRow(row: CardRow): CardItem {
  return {
    id: row.id,
    title: row.title,
    setName: row.set_name,
    price: row.price,
    listPrice: row.list_price,
    conditionGrade: row.condition_grade,
    rarity: row.rarity,
    pokemonType: row.pokemon_type,
    productType: row.product_type,
    sealedType: row.sealed_type,
    images: row.images ?? [],
    sellerHandle: row.seller_handle,
    sellerMessenger: row.seller_messenger,
    status: row.status,
    quantity: row.quantity,
    quantityAvailable: row.quantity_available,
    isFlashSale: row.is_flash_sale,
    isNegotiable: row.is_negotiable,
    allowInstallments: row.allow_installments ?? false,
    pinnedAt: row.pinned_at ? new Date(row.pinned_at).getTime() : null,
    adminId: row.admin_id,
    franchise: normalizeFranchise(row.franchise),
    createdAt: new Date(row.created_at).getTime(),
    holdingOfferId: row.holding_offer_id,
    heldUntil: row.held_until ? new Date(row.held_until).getTime() : null,
  };
}

export function offerFromRow(row: OfferRow): CardOffer {
  return {
    id: row.id,
    cardId: row.card_id,
    buyerHandle: row.buyer_handle,
    buyerId: row.buyer_id,
    offeredAmount: row.offered_amount,
    note: row.note,
    status: row.status,
    counterAmount: row.counter_amount,
    agreedAmount: row.agreed_amount,
    createdAt: new Date(row.created_at).getTime(),
  };
}

export function queueEntryFromRow(row: QueueEntryRow): QueueEntry {
  return {
    id: row.id,
    cardId: row.card_id,
    buyerHandle: row.buyer_handle,
    buyerId: row.buyer_id,
    requestedQuantity: row.requested_quantity,
    fulfillmentMethod: row.fulfillment_method,
    paymentMethod: row.payment_method,
    status: row.status,
    lockedPrice: row.locked_price,
    createdAt: new Date(row.created_at).getTime(),
  };
}

export type WantedCardStatus = "OPEN" | "FULFILLED" | "CLOSED";

/** A buyer's "can't find it" request for a card that isn't listed yet - see supabase/schema.sql's wanted_cards table. */
export interface WantedCard {
  id: string;
  buyerId: string;
  buyerHandle: string;
  cardName: string;
  photoUrl: string;
  status: WantedCardStatus;
  createdAt: number;
  /** What the buyer is willing to spend ("Under ₱500" / "Over ₱500"), or null when they gave no budget. */
  budgetAmount: number | null;
  budgetType: "UNDER" | "OVER" | null;
  /** The seller (admin account) this request is addressed to, or null for a request made before sellers could be chosen (those belong to the shop owner). */
  sellerId: string | null;
}

export interface WantedCardRow {
  id: string;
  buyer_id: string;
  buyer_handle: string;
  card_name: string;
  photo_url: string;
  status: WantedCardStatus;
  created_at: string;
  budget_amount?: number | string | null;
  budget_type?: "UNDER" | "OVER" | null;
  seller_id?: string | null;
}

export function wantedCardFromRow(row: WantedCardRow): WantedCard {
  return {
    id: row.id,
    buyerId: row.buyer_id,
    buyerHandle: row.buyer_handle,
    cardName: row.card_name,
    photoUrl: row.photo_url,
    status: row.status,
    createdAt: new Date(row.created_at).getTime(),
    budgetAmount: row.budget_amount === null || row.budget_amount === undefined ? null : Number(row.budget_amount),
    budgetType: row.budget_type ?? null,
    sellerId: row.seller_id ?? null,
  };
}

export interface AppNotification {
  id: string;
  recipientId: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  /** null = unread. */
  readAt: number | null;
  createdAt: number;
}

export interface NotificationRow {
  id: string;
  recipient_id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export function notificationFromRow(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    recipientId: row.recipient_id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    readAt: row.read_at ? new Date(row.read_at).getTime() : null,
    createdAt: new Date(row.created_at).getTime(),
  };
}

/** A short member comment (plus optional 1-5 stars) left on the home page to confirm the marketplace is legit. */
export interface Vouch {
  id: string;
  buyerId: string;
  buyerHandle: string;
  message: string;
  rating: number | null;
  createdAt: number;
}

export interface VouchRow {
  id: string;
  buyer_id: string;
  buyer_handle: string;
  message: string;
  rating: number | null;
  created_at: string;
}

export function vouchFromRow(row: VouchRow): Vouch {
  return {
    id: row.id,
    buyerId: row.buyer_id,
    buyerHandle: row.buyer_handle,
    message: row.message,
    rating: row.rating,
    createdAt: new Date(row.created_at).getTime(),
  };
}
