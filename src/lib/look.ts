// Looks from the phone mockup, shared by the root layout (server) and the
// look picker (browser). "auto" follows the phone: Trailhead when it's
// light, Campfire when it's dark. The choice is kept in this browser and
// applied before the page draws (THEME_SCRIPT), so it never flashes the
// wrong colors.

export const LOOKS = [
  { value: "auto", label: "Follow my phone", hint: "Trailhead by day, Campfire at night", swatch: ["#1e3a2b", "#2e2823"] },
  { value: "trailhead", label: "Trailhead", hint: "Light, forest green and blaze orange", swatch: ["#1e3a2b", "#d9541a"] },
  { value: "campfire", label: "Campfire", hint: "Dark, warm browns", swatch: ["#2e2823", "#ff8a3d"] },
  { value: "alpine", label: "Alpine", hint: "Light, lake blue", swatch: ["#1d4e74", "#eaf0f4"] },
] as const;

export type Look = (typeof LOOKS)[number]["value"];

export const LOOK_KEY = "wp-look";

export const THEME_SCRIPT = `try{var l=localStorage.getItem("${LOOK_KEY}");if(l==="trailhead"||l==="campfire"||l==="alpine")document.documentElement.setAttribute("data-look",l)}catch(e){}`;
