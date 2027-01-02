import { useId, useState } from "react";
import {
  AlignLeft,
  Banknote,
  ChevronDown,
  Contact,
  MapPin,
  Phone,
  Undo2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { cities, districtsOf, fieldError, labels, withField, type Draft } from "./record-fields";
import { money } from "./core";

type EditorProps = {
  values: Draft;
  initial: Draft;
  checked: boolean;
  change: (next: Draft) => void;
};
function Heading({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return (
    <h3 className="sr-heading">
      <Icon aria-hidden="true" />
      {title}
    </h3>
  );
}
function TextControl({
  name,
  limit,
  area,
  placeholder,
  ...editor
}: EditorProps & { name: string; limit?: number; area?: boolean; placeholder?: string }) {
  const id = useId();
  const { values, initial, checked, change } = editor;
  const value = values[name],
    changed = value !== initial[name] || (name === "price" && values.currency !== initial.currency);
  const [blurred, blur] = useState(false);
  const error = (checked || blurred) && fieldError(name, value);
  const props = {
    id,
    name,
    value,
    placeholder,
    maxLength: limit,
    required: ["title", "description", "display_name", "price"].includes(name),
    onBlur: () => blur(true),
    "aria-invalid": !!error,
    "aria-describedby": error ? id + "-error" : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      change(withField(values, name, e.target.value)),
  };
  return (
    <div className="sr-control" data-changed={changed}>
      <div className="sr-label">
        <label htmlFor={id}>{labels[name]}</label>
        {changed && (
          <button
            type="button"
            title="İlk değere dön"
            aria-label={labels[name] + " değişikliğini geri al"}
            onClick={() =>
              change(
                name === "price"
                  ? { ...values, price: initial.price, currency: initial.currency }
                  : withField(values, name, initial[name]),
              )
            }
          >
            <Undo2 />
          </button>
        )}
        {limit && name !== "phone" && (
          <small>
            {value.length} / {limit}
          </small>
        )}
      </div>
      {area ? (
        <textarea {...props} rows={name === "bio" ? 3 : 5} />
      ) : name === "price" ? (
        <div className="sr-amount">
          <input
            {...props}
            type="number"
            step="any"
            min={1}
            max={1_000_000_000}
            inputMode="decimal"
          />
          <select
            aria-label="Para birimi"
            name="currency"
            value={values.currency}
            onChange={(e) => change(withField(values, "currency", e.target.value))}
          >
            <option value="TRY">₺ TRY</option>
            <option value="USD">$ USD</option>
            <option value="EUR">€ EUR</option>
          </select>
        </div>
      ) : (
        <input {...props} type={name === "phone" ? "tel" : "text"} />
      )}
      {error && (
        <small role="alert" id={id + "-error"}>
          {error}
        </small>
      )}
    </div>
  );
}
function Location({ values, initial, change }: EditorProps) {
  return (
    <section className="sr-group">
      <div className="sr-location">
        <Heading icon={MapPin} title="Konum" />
        {(values.city !== initial.city || values.district !== initial.district) && (
          <button
            type="button"
            onClick={() => change({ ...values, city: initial.city, district: initial.district })}
          >
            <Undo2 /> Konumu geri al
          </button>
        )}
      </div>
      <div className="sr-pair">
        {["city", "district"].map((name) => {
          const city = name === "city",
            value = values[name];
          const choices = city ? cities : districtsOf(values.city);
          return (
            <label key={name} className="sr-control" data-changed={value !== initial[name]}>
              <span className="sr-label">{labels[name]}</span>
              <span className="sr-select">
                <select
                  name={name}
                  value={value}
                  onChange={(e) => change(withField(values, name, e.target.value))}
                >
                  <option value="" disabled={city && !!initial.city && "price" in initial}>
                    {city ? "İl seçin" : values.city ? "İlçe seçin" : "Önce il seçin"}
                  </option>
                  {value && !choices.includes(value) && <option>{value}</option>}
                  {choices.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
                <ChevronDown />
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
}
export function DraftFields(props: EditorProps) {
  const { initial, values } = props;
  if ("price" in initial)
    return (
      <>
        <section className="sr-group">
          <Heading title="İlanı düzenle" icon={AlignLeft} />
          <TextControl {...props} name="title" limit={100} placeholder="İlan başlığını yazın" />
          <TextControl
            {...props}
            name="description"
            limit={5000}
            area
            placeholder="Ürünün durumunu ve özelliklerini anlatın"
          />
        </section>
        <section className="sr-group">
          <Heading icon={Banknote} title="Satış fiyatı" />
          <div className="sr-pair sr-pricing">
            <TextControl {...props} name="price" />
            <div className="sr-price-note">
              <small>Kayıtlı fiyat</small>
              <strong>{money(+initial.price, initial.currency)}</strong>
              {initial.currency === values.currency &&
                +values.price > 0 &&
                +values.price !== +initial.price && (
                  <small>
                    {+values.price > +initial.price ? "+" : ""}
                    {money(+values.price - +initial.price, initial.currency)}
                  </small>
                )}
            </div>
          </div>
        </section>
        <Location {...props} />
      </>
    );
  return (
    <>
      <section className="sr-group">
        <Heading title="Profili düzenle" icon={UserRound} />
        <TextControl {...props} name="display_name" limit={60} placeholder="Üyenin görünen adı" />
        <TextControl
          {...props}
          name="bio"
          limit={400}
          area
          placeholder="Profilde gösterilecek kısa açıklama"
        />
      </section>
      <section className="sr-group">
        <Heading title="İletişim" icon={Contact} />
        <TextControl {...props} name="phone" limit={20} placeholder="05xx xxx xx xx" />
        <small className="sr-help">
          <Phone /> Telefonu kaldırmak için alanı boş bırakın.
        </small>
      </section>
      <Location {...props} />
    </>
  );
}
