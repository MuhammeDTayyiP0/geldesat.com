import { TURKEY_CITIES } from "@/lib/data/locations";

export type Draft = Record<string, string>;
export const cities = TURKEY_CITIES.map((c) => c.name);
export const districtsOf = (city: string) =>
  TURKEY_CITIES.find((c) => c.name === city)?.districts ?? [];
export function withField(values: Draft, name: string, value: string) {
  const next: Draft = { ...values, [name]: value };
  if (name === "city" && value !== values.city && !districtsOf(value).includes(values.district))
    next.district = "";
  return next;
}
export const labels: Draft = {
  title: "İlan başlığı",
  description: "Açıklama",
  price: "Fiyat",
  currency: "Para birimi",
  display_name: "Ad soyad",
  bio: "Hakkında",
  phone: "Telefon",
  city: "İl",
  district: "İlçe",
};
export function changedFields(initial: Draft, draft: Draft) {
  return Object.keys(initial).filter((k) => initial[k] !== draft[k]);
}
export function fieldError(name: string, value: string) {
  const length = value.trim().length;
  if (name === "price" && (!Number.isFinite(Number(value)) || +value < 1 || +value > 1_000_000_000))
    return "1 ile 1.000.000.000 arasında bir tutar girin.";
  const min = ({ title: 5, description: 10, display_name: 2 } as Record<string, number>)[name];
  if (min && length < min) return "En az " + min + " karakter girin.";
  return "";
}
