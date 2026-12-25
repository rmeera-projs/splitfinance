import {
  Car,
  Clapperboard,
  HeartPulse,
  House,
  Plane,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Utensils,
} from "lucide-react";

// One icon and tint per category in the server's fixed list (see
// categorizationService.js). Anything unrecognised gets the "Other" receipt,
// so a category added there first still renders.
const OTHER = { Icon: Receipt, tint: "bg-gray-100 text-gray-600" };
const CATEGORIES = {
  "Food & Drink": { Icon: Utensils, tint: "bg-orange-100 text-orange-700" },
  Groceries: { Icon: ShoppingCart, tint: "bg-lime-100 text-lime-700" },
  Transportation: { Icon: Car, tint: "bg-sky-100 text-sky-700" },
  "Housing & Utilities": { Icon: House, tint: "bg-indigo-100 text-indigo-700" },
  Entertainment: { Icon: Clapperboard, tint: "bg-violet-100 text-violet-700" },
  Shopping: { Icon: ShoppingBag, tint: "bg-pink-100 text-pink-700" },
  Travel: { Icon: Plane, tint: "bg-cyan-100 text-cyan-700" },
  "Health & Wellness": { Icon: HeartPulse, tint: "bg-rose-100 text-rose-700" },
};

export default function CategoryIcon({ category }) {
  const { Icon, tint } = CATEGORIES[category] || OTHER;
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 w-10 h-10 rounded-xl transition-colors duration-300 ${tint}`}
    >
      <Icon size={20} />
    </span>
  );
}
