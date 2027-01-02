import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  MapPin,
  Mail,
  Phone,
  CalendarDays,
  Eye,
  Heart,
  MessagesSquare,
  ImageOff,
} from "lucide-react";
import type { AdminListingDetail } from "@/lib/server/admin/listings";
import type { AdminUserDetail } from "@/lib/server/admin/users";
import { date, money, number } from "./core";
import { Modal, Face, Tag } from "./widgets";
import { useSpace } from "./session";
import { Valley } from "./Valley";
import type { Draft } from "./record-fields";

function Landscape() {
  const { night } = useSpace();
  return (
    <div className="sr-landscape">
      <Valley night={night} evening={false} />
    </div>
  );
}
function Gallery({ images, title }: { images: string[]; title: string }) {
  const [index, pick] = useState(0);
  const [zoom, setZoom] = useState(false);
  const position = Math.min(index, images.length - 1);
  if (!images.length)
    return (
      <div className="sr-gallery sr-no-photo">
        <Landscape />
        <span>
          <ImageOff /> Fotoğraf yok
        </span>
      </div>
    );
  const move = (offset: number) => pick((position + images.length + offset) % images.length);
  const controls = images.length > 1 && (
    <>
      <button
        className="sr-prev"
        type="button"
        aria-label="Önceki fotoğraf"
        onClick={() => move(-1)}
      >
        <ChevronLeft />
      </button>
      <button
        className="sr-next"
        type="button"
        aria-label="Sonraki fotoğraf"
        onClick={() => move(1)}
      >
        <ChevronRight />
      </button>
      <span className="sr-count" aria-live="polite">
        {position + 1} / {images.length}
      </span>
    </>
  );
  return (
    <>
      <div className="sr-gallery">
        <button
          className="sr-photo"
          type="button"
          aria-label="Fotoğrafı büyüt"
          onClick={() => setZoom(true)}
        >
          <img src={images[position]} alt={title} />
          <Maximize2 />
        </button>
        {controls}
      </div>
      {zoom && (
        <Modal name="İlan fotoğrafları" close={() => setZoom(false)}>
          <div
            className="sr-zoom"
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") move(-1);
              if (e.key === "ArrowRight") move(1);
            }}
          >
            <img src={images[position]} alt={title} />
            {controls}
          </div>
        </Modal>
      )}
    </>
  );
}
function Place({ city, district }: { city?: string | null; district?: string | null }) {
  const text = [district, city].filter(Boolean).join(", ");
  return text ? (
    <p className="sr-line">
      <MapPin />
      {text}
    </p>
  ) : null;
}
export function ListingPreview({ data, draft }: { data: AdminListingDetail; draft: Draft }) {
  const { listing: l, seller } = data;
  const title = draft.title ?? l.title;
  const price = draft.price ?? String(l.price);
  return (
    <>
      <Gallery title={title} images={l.images} />
      <div className="sr-card-title">
        <div className="sr-meta">
          <small>
            #{l.listing_no} · {l.category_name}
          </small>
          <Tag value={l.status} />
        </div>
        <h2>{title || "Başlık girilmedi"}</h2>
        <strong className="sr-price">
          {price && Number.isFinite(+price) ? money(+price, draft.currency ?? l.currency) : "—"}
        </strong>
        <Place city={draft.city ?? l.city} district={draft.district ?? l.district} />
      </div>
      <div className="sr-stats">
        <span>
          <Eye />
          <b>{number(l.view_count)}</b>Görüntüleme
        </span>
        <span>
          <Heart />
          <b>{number(l.fav_count)}</b>Favori
        </span>
        <span>
          <MessagesSquare />
          <b>{number(l.conversations)}</b>Mesaj
        </span>
      </div>
      <div className="sr-seller">
        <Face name={l.seller_name} src={seller?.avatar_url} />
        <div>
          <small>Satıcı</small>
          <strong>{l.seller_name}</strong>
          {seller && (
            <small>
              {seller.listings_total} ilan · {seller.reports_against} şikâyet
            </small>
          )}
        </div>
        {seller?.banned && <Tag value="Engelli" />}
      </div>
    </>
  );
}
export function MemberPreview({ user: u, draft }: { user: AdminUserDetail["user"]; draft: Draft }) {
  const name = draft.display_name ?? u.display_name;
  const { scope } = useSpace();
  return (
    <>
      <div className="sr-portrait">
        <Landscape />
        <Face name={name} src={u.avatar_url} />
      </div>
      <div className="sr-card-title">
        <Tag value={u.banned_at ? "Engelli" : u.role} />
        <h2>{name || "İsimsiz üye"}</h2>
        <Place
          city={draft.city ?? u.city}
          district={scope === "owner" ? (draft.district ?? u.district) : null}
        />
      </div>
      <div className="sr-stats">
        <span>
          <b>{number(u.listing_count)}</b>Toplam ilan
        </span>
        <span>
          <b>{number(u.active_count)}</b>Yayında
        </span>
      </div>
      <div className="sr-contacts">
        <p className="sr-line">
          <Mail />
          {u.email || "E-posta yok"}
        </p>
        <p className="sr-line">
          <Phone />
          {(draft.phone ?? u.phone) || "Telefon yok"}
        </p>
        <p className="sr-line">
          <CalendarDays />
          Kayıt · {date(u.created_at, true)}
        </p>
      </div>
      {scope === "owner" && (draft.bio ?? u.bio) && <p className="sr-bio">{draft.bio ?? u.bio}</p>}
    </>
  );
}
