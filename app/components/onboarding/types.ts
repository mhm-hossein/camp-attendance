import type { IconName } from "../icons";

export type TourRole = "member" | "admin";

export type TourPlacement = "auto" | "top" | "bottom";

export type TourStep = {
  id: string;
  /** Exact pathname this step lives on. */
  route: string;
  /** Value of the target's data-tour-id attribute. */
  target: string;
  title: string;
  body: string;
  hint?: string;
  icon?: IconName;
  placement?: TourPlacement;
  /** Extra space around the highlighted element. */
  padding?: number;
  /** Hidden from everyone except the primary admin. */
  ownerOnly?: boolean;
  /** Silently skip the step when its target never appears. */
  optional?: boolean;
  /** Only shown when the desktop sidebar is visible (>= 1024px). */
  desktopOnly?: boolean;
  /** Opens the account dropdown before spotlighting it. */
  openMenu?: boolean;
};

export type PreviewKind =
  | "timeline"
  | "punch"
  | "card"
  | "requests"
  | "seats"
  | "reports"
  | "support";

/** The real membership card data shown in the panel guide's card slide. */
export type OnboardingCard = {
  firstName: string;
  lastName: string;
  nationalId: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  membershipStart: string | null;
  membershipEnd: string | null;
  token: string;
  passUrl: string;
  /** Demo cards hide the sample holder's name, like real member data. */
  blurName?: boolean;
};

/** A one-off tour that runs separately from the main panel guide. */
export type TourSpec = {
  /** Storage suffix, unique per tour (e.g. "first-punch"). */
  id: string;
  /** Shown in the step header instead of "راهنمای کامل/سریع پنل". */
  title: string;
  /** Only run when the server says the user is in the right state. */
  enabled: boolean;
  steps: TourStep[];
};

export type WelcomeSlide = {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  icon: IconName;
  points: string[];
  preview: PreviewKind;
};
