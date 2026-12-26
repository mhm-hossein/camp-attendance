import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import { TourHost } from "./tour-host";
import { Welcome } from "./welcome";
import {
  clearProgress,
  hasSeenWelcome,
  isTourDone,
  loadProgress,
  markTourDone,
  markWelcomeSeen,
  saveProgress,
} from "./storage";
import type { OnboardingCard, TourRole, TourSpec, TourStep, WelcomeSlide } from "./types";

type OnboardingContextValue = {
  start: () => void;
  stop: () => void;
  active: boolean;
};

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

/** Null on public pages that do not mount an onboarding provider. */
export function useOnboarding(): OnboardingContextValue | null {
  return useContext(OnboardingContext);
}

export function OnboardingProvider({
  role,
  userId,
  isOwner = false,
  steps,
  slides,
  userName,
  card,
  secondary,
  homePath,
  children,
}: {
  role: TourRole;
  userId: string;
  isOwner?: boolean;
  steps: TourStep[];
  slides: WelcomeSlide[];
  /** Shown on the sample membership card inside the welcome preview. */
  userName?: string;
  /** The real membership card shown on the guide's card slide. */
  card?: OnboardingCard | null;
  /** Optional one-off tour (e.g. the first attendance after activation). */
  secondary?: TourSpec | null;
  /** Where to land after the tour ends (e.g. the panel dashboard). */
  homePath?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<"idle" | "welcome" | "tour">("idle");
  const [mode, setMode] = useState<"main" | "secondary">("main");
  const [index, setIndex] = useState(0);
  // The desktop sidebar steps make no sense on phones where navigation lives
  // in the slide-in drawer, so they are filtered out below `lg`.
  const [isDesktop, setIsDesktop] = useState(false);
  // Guarantee exactly one onboarding decision per account on this device, even
  // if React re-runs the effect (StrictMode, HMR, dependency churn).
  const decidedFor = useRef<string | null>(null);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const visibleSteps = useMemo(
    () =>
      steps.filter(
        (step) =>
          (!step.ownerOnly || isOwner) && (!step.desktopOnly || isDesktop),
      ),
    [steps, isOwner, isDesktop],
  );

  const secondarySteps = useMemo(
    () => (secondary?.enabled ? secondary.steps : []),
    [secondary],
  );

  const activeSteps = mode === "secondary" ? secondarySteps : visibleSteps;
  // Storage suffix; the main tour keeps the legacy keys without a suffix.
  const tourKey = mode === "secondary" ? secondary?.id : undefined;

  useEffect(() => {
    setMounted(true);
  }, []);

  // Decide once, on the client, whether this user should see the welcome,
  // resume a half-finished tour, or run the one-off follow-up tour.
  // First login on a device always gets the welcome popup because nothing is
  // stored for this account yet.
  useEffect(() => {
    if (!mounted) return;
    const decisionKey = `${role}:${userId}`;
    if (decidedFor.current === decisionKey) return;
    decidedFor.current = decisionKey;

    const maybeSecondary = () => {
      if (!secondary?.enabled) return false;
      if (isTourDone(role, userId, secondary.id)) return false;
      setMode("secondary");
      setIndex(0);
      setPhase("tour");
      return true;
    };

    if (isTourDone(role, userId)) {
      maybeSecondary();
      return;
    }
    if (!hasSeenWelcome(role, userId)) {
      setPhase("welcome");
      return;
    }
    const saved = loadProgress(role, userId);
    if (saved !== null && saved < visibleSteps.length) {
      setMode("main");
      setIndex(saved);
      setPhase("tour");
      return;
    }
    maybeSecondary();
  }, [mounted, role, userId, visibleSteps.length, secondary]);

  useEffect(() => {
    if (index > activeSteps.length - 1) {
      setIndex(Math.max(0, activeSteps.length - 1));
    }
  }, [index, activeSteps.length]);

  const start = useCallback(() => {
    clearProgress(role, userId);
    setMode("main");
    setIndex(0);
    // Replay the full guide: the welcome slides first, then the tour itself.
    setPhase("welcome");
  }, [role, userId]);

  const finish = useCallback(() => {
    markTourDone(role, userId, tourKey);
    if (mode === "main") markWelcomeSeen(role, userId);
    clearProgress(role, userId, tourKey);
    setPhase("idle");
    // The one-off follow-up tour (e.g. first punch) belongs to the page it
    // runs on, so it must not send the member back to the dashboard.
    if (mode === "main" && homePath) navigate(homePath);
  }, [role, userId, mode, tourKey, homePath, navigate]);

  const next = useCallback(() => {
    if (index >= activeSteps.length - 1) {
      finish();
      return;
    }
    const target = index + 1;
    setIndex(target);
    saveProgress(role, userId, target, tourKey);
  }, [index, activeSteps.length, finish, role, userId, tourKey]);

  const prev = useCallback(() => {
    if (index <= 0) return;
    const target = index - 1;
    setIndex(target);
    saveProgress(role, userId, target, tourKey);
  }, [index, role, userId, tourKey]);

  const completeWelcome = useCallback(
    (openTour: boolean) => {
      markWelcomeSeen(role, userId);
      if (openTour) {
        setMode("main");
        setIndex(0);
        saveProgress(role, userId, 0);
        setPhase("tour");
      } else {
        setPhase("idle");
      }
    },
    [role, userId],
  );

  const value = useMemo(
    () => ({ start, stop: finish, active: phase === "tour" }),
    [start, finish, phase],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
      {mounted && phase === "welcome" ? (
        <Welcome
          role={role}
          slides={slides}
          userName={userName}
          card={card}
          onStart={() => completeWelcome(true)}
          onSkip={() => completeWelcome(false)}
        />
      ) : null}
      {mounted && phase === "tour" && activeSteps.length > 0 ? (
        <TourHost
          key={mode}
          steps={activeSteps}
          index={Math.min(index, activeSteps.length - 1)}
          onNext={next}
          onPrev={prev}
          onClose={finish}
          label={mode === "secondary" ? secondary?.title : undefined}
          tourTitle={mode === "secondary" ? secondary?.title : undefined}
        />
      ) : null}
    </OnboardingContext.Provider>
  );
}
