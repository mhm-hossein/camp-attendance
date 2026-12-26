import type { Route } from "./+types/admin.settings";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { Form, useFetcher, useRevalidator } from "react-router";
import {
  requireAdmin,
  mutationGuard,
  adminMutationLimit,
  fail,
  zodFieldErrors,
} from "~/.server/guards";
import {
  getSettings,
  saveCampIntro,
  saveSettings,
} from "~/.server/services/settings";
import { listStudentOptions } from "~/.server/services/students";
import {
  getDataCounts,
  purgeData,
  type PurgeKind,
} from "~/.server/services/maintenance";
import { logAudit } from "~/.server/services/audit";
import { clientIp } from "~/.server/session";
import { publishLive } from "~/.server/realtime/publish";
import { todayLocalDate } from "~/shared/date";
import { campIntroSchema, settingsSchema } from "~/shared/schemas";
import { TIMEZONE_OPTIONS, WORK_DAYS } from "~/shared/constants";
import { SEAT_HALLS, isHallId, type HallId } from "~/shared/seat-layout";
import { toPersianDigits } from "~/shared/persian";
import {
  ORG_LOGO_ACCEPTED_TYPES,
  ORG_LOGO_INPUT_MAX_BYTES,
  ORG_LOGO_MAX_DATA_URL,
  ORG_LOGO_MAX_DIMENSION,
  isOrgLogoDataUrl,
} from "~/shared/org-logo";
import {
  CAMP_GALLERY_ASPECT,
  CAMP_GALLERY_MAX_DATA_URL,
  CAMP_GALLERY_MAX_IMAGES,
  CAMP_INTRO_MAX_BOXES,
  isCampIntroBoxWide,
  type CampGalleryImage,
  type CampIntroBox,
} from "~/shared/camp-intro";
import { GooSwitch } from "~/components/dui/goo-switch";
import { DangerHoverButton } from "~/components/animations";
import type { ActionResult, AppSettings } from "~/shared/types";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Combobox,
  Field,
  Input,
  LinkButton,
  Modal,
  NumericInput,
  PageHeader,
  Progress,
  Select,
  Textarea,
  Toast,
  toastKey,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { TimeInput24 } from "~/components/time-input-24";

const MOBILE_SECTIONS = [
  { id: "basic", label: "مشخصات سامانه" },
  { id: "halls", label: "دسترسی سالن‌ها" },
  { id: "security", label: "امنیت و نشست‌ها" },
  { id: "public", label: "صفحه عمومی" },
  { id: "hours", label: "ساعت کاری" },
  { id: "intro", label: "معرفی کمپ" },
  { id: "print", label: "چاپ و خروجی" },
  { id: "cleanup", label: "حذف داده‌ها" },
] as const;
type MobileSettingsSection = (typeof MOBILE_SECTIONS)[number]["id"];

function draftFromWorkHours(
  workHours: Record<string, { start: string; end: string }>,
): Record<string, { start: string; end: string }> {
  const draft: Record<string, { start: string; end: string }> = {};
  for (const day of WORK_DAYS) {
    const value = workHours[day.key];
    draft[day.key] = {
      start: value?.start ?? "07:00",
      end: value?.end ?? "20:00",
    };
  }
  return draft;
}

function maskGalleryForAudit(gallery: CampGalleryImage[]) {
  return gallery.map((image) => ({
    id: image.id,
    caption: image.caption,
    src: image.src ? "[image]" : "",
  }));
}

function maskSettingsForAudit(settings: AppSettings) {
  return {
    ...settings,
    orgLogo: settings.orgLogo ? "[logo]" : null,
    campGallery: maskGalleryForAudit(settings.campGallery),
  };
}

function newIntroId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Small RTL reorder pair: right arrow moves an item earlier, left moves it later. */
function ReorderButtons({
  index,
  count,
  onMove,
}: {
  index: number;
  count: number;
  onMove: (delta: -1 | 1) => void;
}) {
  const button =
    "inline-flex size-7 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-100 hover:text-brand-700 disabled:pointer-events-none disabled:opacity-30";
  return (
    <span className="inline-flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => onMove(-1)}
        disabled={index === 0}
        aria-label="انتقال به قبل"
        title="انتقال به قبل"
        className={button}
      >
        <Icon name="arrow-right" className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onMove(1)}
        disabled={index === count - 1}
        aria-label="انتقال به بعد"
        title="انتقال به بعد"
        className={button}
      >
        <Icon name="arrow-left" className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

/**
 * Center-crops an uploaded image to the 16:9 slider ratio, scales it down to
 * a sensible width and encodes it as a WebP/JPEG data URL under the settings
 * size budget.
 */
async function fileToSixteenNineDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("image-load"));
      element.src = objectUrl;
    });
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!sourceWidth || !sourceHeight) throw new Error("image-size");
    let cropWidth = sourceWidth;
    let cropHeight = Math.round(sourceWidth / CAMP_GALLERY_ASPECT);
    if (cropHeight > sourceHeight) {
      cropHeight = sourceHeight;
      cropWidth = Math.round(sourceHeight * CAMP_GALLERY_ASPECT);
    }
    const cropX = Math.max(0, Math.round((sourceWidth - cropWidth) / 2));
    const cropY = Math.max(0, Math.round((sourceHeight - cropHeight) / 2));
    const outputWidth = Math.min(1280, cropWidth);
    const outputHeight = Math.max(
      1,
      Math.round(outputWidth / CAMP_GALLERY_ASPECT),
    );
    const canvas = document.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, outputWidth, outputHeight);
    context.drawImage(
      image,
      cropX,
      cropY,
      cropWidth,
      cropHeight,
      0,
      0,
      outputWidth,
      outputHeight,
    );
    let dataUrl = "";
    for (const quality of [0.82, 0.7, 0.58, 0.45, 0.32]) {
      const candidate = canvas.toDataURL("image/webp", quality);
      dataUrl = candidate.startsWith("data:image/webp")
        ? candidate
        : canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= CAMP_GALLERY_MAX_DATA_URL) break;
    }
    if (!dataUrl || dataUrl.length > CAMP_GALLERY_MAX_DATA_URL) {
      throw new Error("image-too-large");
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("reader"));
    };
    reader.onerror = () => reject(new Error("reader-error"));
    reader.readAsDataURL(file);
  });
}

/**
 * Resizes and compresses an uploaded organisation logo before it is posted
 * with the settings form. Small SVGs keep their vector source; raster images
 * are downscaled to a sensible logo size and encoded as WebP (falling back to
 * PNG) until the data URL fits under the settings budget.
 */
async function fileToOrgLogoDataUrl(
  file: File,
  onProgress?: (value: number) => void,
): Promise<string> {
  if (!(ORG_LOGO_ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    throw new Error("image-type");
  }
  if (file.size > ORG_LOGO_INPUT_MAX_BYTES) {
    throw new Error("image-too-large");
  }
  if (file.type === "image/svg+xml") {
    const raw = await readFileAsDataUrl(file);
    if (isOrgLogoDataUrl(raw)) {
      onProgress?.(100);
      return raw;
    }
  }

  onProgress?.(20);
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("image-load"));
      element.src = objectUrl;
    });
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!sourceWidth || !sourceHeight) throw new Error("image-size");
    onProgress?.(55);

    const scale = Math.min(
      1,
      ORG_LOGO_MAX_DIMENSION / Math.max(sourceWidth, sourceHeight),
    );
    const baseWidth = Math.max(1, Math.round(sourceWidth * scale));
    const baseHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");

    let supportsWebp = false;
    for (const factor of [1, 0.8, 0.65, 0.5, 0.4, 0.3, 0.2]) {
      const width = Math.max(1, Math.round(baseWidth * factor));
      const height = Math.max(1, Math.round(baseHeight * factor));
      canvas.width = width;
      canvas.height = height;
      context.clearRect(0, 0, width, height);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, width, height);
      onProgress?.(75);

      if (!supportsWebp) {
        supportsWebp = canvas
          .toDataURL("image/webp", 0.8)
          .startsWith("data:image/webp");
      }
      const qualities = supportsWebp
        ? [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.32]
        : [1];
      for (const quality of qualities) {
        const candidate = supportsWebp
          ? canvas.toDataURL("image/webp", quality)
          : canvas.toDataURL("image/png");
        if (candidate.length <= ORG_LOGO_MAX_DATA_URL) {
          onProgress?.(100);
          return candidate;
        }
      }
    }
    throw new Error("image-too-large");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function loader({ request }: Route.LoaderArgs) {
  const admin = await requireAdmin(request);
  const [settings, students, counts] = await Promise.all([
    getSettings(true),
    listStudentOptions(),
    getDataCounts(),
  ]);
  return { settings, students, counts, isPrimary: admin.isPrimary };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const ip = clientIp(request);
  if (intent === "purge") {
    if (!admin.isPrimary) {
      return fail("حذف دسته‌ای داده‌ها فقط توسط مدیر اصلی امکان‌پذیر است.");
    }
    const kindRaw = String(form.get("kind") ?? "");
    if (
      kindRaw !== "payments" &&
      kindRaw !== "attendance" &&
      kindRaw !== "students"
    ) {
      return fail("دسته داده انتخاب‌شده معتبر نیست.");
    }
    const studentId = String(form.get("studentId") ?? "") || null;
    const result = await purgeData(kindRaw as PurgeKind, studentId, admin, ip);
    return result.ok
      ? {
          ok: true as const,
          message: `${toPersianDigits(result.deleted)} رکورد حذف شد.`,
          purged: true,
          deleted: result.deleted,
          form: "purge" as const,
        }
      : fail(result.error);
  }

  if (intent === "campIntro") {
    let boxes: unknown;
    let gallery: unknown;
    try {
      boxes = JSON.parse(String(form.get("boxes") ?? "[]"));
      gallery = JSON.parse(String(form.get("gallery") ?? "[]"));
    } catch {
      return fail("داده‌های معرفی کمپ مطالعاتی معتبر نیست.");
    }
    const parsedIntro = campIntroSchema.safeParse({ boxes, gallery });
    if (!parsedIntro.success) {
      return fail(
        parsedIntro.error.issues[0]?.message ??
          "داده‌های معرفی کمپ مطالعاتی معتبر نیست.",
        zodFieldErrors(parsedIntro.error),
      );
    }
    const before = await getSettings(true);
    await saveCampIntro(parsedIntro.data, admin.adminId);
    await logAudit({
      actor: admin,
      action: "settings.camp_intro",
      targetType: "settings",
      targetId: "camp_intro",
      before: {
        boxes: before.campIntroBoxes,
        gallery: maskGalleryForAudit(before.campGallery),
      },
      after: {
        boxes: parsedIntro.data.boxes,
        gallery: maskGalleryForAudit(parsedIntro.data.gallery),
      },
      ip,
    });
    return {
      ok: true as const,
      message: "معرفی کمپ مطالعاتی با موفقیت ذخیره شد.",
      form: "campIntro" as const,
    };
  }

  const grades = String(form.get("grades") ?? "")
    .split(/[\n,،]/)
    .map((grade) => grade.trim())
    .filter(Boolean);

  const workHours = Object.fromEntries(
    WORK_DAYS.map((day) => [
      day.key,
      {
        enabled: String(form.get(`wh_${day.key}_enabled`)) === "on",
        start: String(form.get(`wh_${day.key}_start`) ?? "07:00"),
        end: String(form.get(`wh_${day.key}_end`) ?? "20:00"),
      },
    ]),
  );

  // Organisation logo: a new compressed upload wins, the remove action drops
  // the current one, and otherwise the previously stored data URL is kept.
  let orgLogo: string | null = null;
  const logoFile = form.get("orgLogo");
  const logoData = String(form.get("orgLogoData") ?? "").trim();
  if (String(form.get("removeOrgLogo") ?? "") === "on") {
    orgLogo = null;
  } else if (logoData) {
    if (!isOrgLogoDataUrl(logoData)) {
      return fail("فرمت لوگوی سازمان معتبر نیست.");
    }
    if (logoData.length > ORG_LOGO_MAX_DATA_URL) {
      return fail("حجم لوگو پس از فشرده‌سازی نباید بیش از ۵۰۰ کیلوبایت باشد.");
    }
    orgLogo = logoData;
  } else if (logoFile instanceof File && logoFile.size > 0) {
    if (
      !(ORG_LOGO_ACCEPTED_TYPES as readonly string[]).includes(logoFile.type)
    ) {
      return fail("لوگو باید یک تصویر باشد (PNG، JPEG، SVG یا WebP).");
    }
    const bytes = new Uint8Array(await logoFile.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const rawDataUrl = `data:${logoFile.type};base64,${btoa(binary)}`;
    if (!isOrgLogoDataUrl(rawDataUrl)) {
      return fail("حجم لوگو پس از فشرده‌سازی نباید بیش از ۵۰۰ کیلوبایت باشد.");
    }
    orgLogo = rawDataUrl;
  } else {
    const existing = String(form.get("orgLogoExisting") ?? "").trim();
    // The hidden field is client-controlled, so it gets the same check as a
    // fresh upload: a tampered value would otherwise be stored as the logo
    // and later rendered as an image source.
    orgLogo = existing && isOrgLogoDataUrl(existing) ? existing : null;
  }

  const parsed = settingsSchema.safeParse({
    campName: form.get("campName"),
    timezone: form.get("timezone"),
    grades,
    requireAttendanceApproval:
      String(form.get("requireAttendanceApproval")) === "true",
    studentSessionDays: form.get("studentSessionDays"),
    adminSessionHours: form.get("adminSessionHours"),
    workHours,
    disabledSeatHalls: form
      .getAll("disabledSeatHalls")
      .map(String)
      .filter(isHallId),
    showPublicAttendance: String(form.get("showPublicAttendance")) !== "false",
    showPublicSeats: String(form.get("showPublicSeats")) !== "false",
    orgName: form.get("orgName"),
    orgLogo,
  });

  if (!parsed.success) {
    return fail("تنظیمات واردشده معتبر نیست.", zodFieldErrors(parsed.error));
  }

  const before = await getSettings(true);
  await saveSettings(parsed.data, admin.adminId);
  // Push a fresh (possibly empty) snapshot so toggling the public board off
  // clears already-open boards instead of leaving stale rows on screen.
  await publishLive({
    kind: "remove",
    date: todayLocalDate(parsed.data.timezone),
    ref: "__settings__",
  });
  await logAudit({
    actor: admin,
    action: "settings.update",
    targetType: "settings",
    before: maskSettingsForAudit(before),
    after: maskSettingsForAudit({ ...before, ...parsed.data }),
    ip,
  });
  return {
    ok: true as const,
    message: "تنظیمات با موفقیت ذخیره شد.",
    form: "settings" as const,
  };
}

export function meta() {
  return [{ title: "تنظیمات | سرو" }];
}

export default function AdminSettings({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { settings, students, counts, isPrimary } = loaderData;
  const [mobileSection, setMobileSection] =
    useState<MobileSettingsSection | null>("basic");
  const mobileSections = MOBILE_SECTIONS.filter(
    (item) => item.id !== "cleanup" || isPrimary,
  );
  const [workDraft, setWorkDraft] = useState<
    Record<string, { start: string; end: string }>
  >(() => draftFromWorkHours(settings.workHours));
  const fieldErrors =
    actionData && !actionData.ok ? actionData.fieldErrors : undefined;
  const [disabledHalls, setDisabledHalls] = useState<HallId[]>(
    () => settings.disabledSeatHalls,
  );
  const [approvalRequired, setApprovalRequired] = useState(
    settings.requireAttendanceApproval,
  );
  const [showAttendance, setShowAttendance] = useState(
    settings.showPublicAttendance,
  );
  const [showSeats, setShowSeats] = useState(settings.showPublicSeats);
  const [logoPreview, setLogoPreview] = useState<string | null>(
    settings.orgLogo,
  );
  const [logoData, setLogoData] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [dirty, setDirty] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [introBoxes, setIntroBoxes] = useState<CampIntroBox[]>(
    () => settings.campIntroBoxes,
  );
  const [gallery, setGallery] = useState<CampGalleryImage[]>(
    () => settings.campGallery,
  );
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoProgress, setLogoProgress] = useState(0);
  const [galleryModalOpen, setGalleryModalOpen] = useState(false);
  const [modalFiles, setModalFiles] = useState<File[]>([]);
  const [modalCaption, setModalCaption] = useState("");
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [galleryProgress, setGalleryProgress] = useState({ done: 0, total: 0 });
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [galleryDragActive, setGalleryDragActive] = useState(false);
  const [introDirty, setIntroDirty] = useState(false);
  const markDirty = () => setDirty(true);
  const markIntroDirty = () => setIntroDirty(true);

  const boxesJson = useMemo(() => JSON.stringify(introBoxes), [introBoxes]);
  const galleryJson = useMemo(() => JSON.stringify(gallery), [gallery]);

  // Re-sync the controlled fields when the loader delivers new settings (after
  // a save or when another admin changed them and the page revalidated). The
  // serialised key keeps an unrelated revalidation from wiping an in-progress
  // edit whose server-side value did not change. The introduction content has
  // its own key so saving the main settings form never discards intro edits.
  const settingsKey = useMemo(
    () =>
      JSON.stringify({
        ...settings,
        campIntroBoxes: undefined,
        campGallery: undefined,
      }),
    [settings],
  );
  const serverIntroKey = useMemo(
    () =>
      JSON.stringify({
        boxes: settings.campIntroBoxes,
        gallery: settings.campGallery.map((image) => ({
          id: image.id,
          caption: image.caption,
          srcLength: image.src.length,
        })),
      }),
    [settings],
  );
  useEffect(() => {
    setWorkDraft(draftFromWorkHours(settings.workHours));
    setDisabledHalls(settings.disabledSeatHalls);
    setApprovalRequired(settings.requireAttendanceApproval);
    setShowAttendance(settings.showPublicAttendance);
    setShowSeats(settings.showPublicSeats);
    setLogoPreview(settings.orgLogo);
    setLogoData(null);
    setLogoError(null);
    setLogoUploading(false);
    setRemoveLogo(false);
  }, [settingsKey]);
  useEffect(() => {
    setIntroBoxes(settings.campIntroBoxes);
    setGallery(settings.campGallery);
    setModalCaption("");
    setGalleryError(null);
    setIntroDirty(false);
  }, [serverIntroKey]);

  useLayoutEffect(() => {
    if (!actionData?.ok) return;
    const form = "form" in actionData ? actionData.form : null;
    if (form === "campIntro") {
      setIntroDirty(false);
    } else if (form !== "purge") {
      setDirty(false);
    }
  }, [actionData]);

  const handleLogoSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setRemoveLogo(false);
    setLogoError(null);
    setLogoUploading(true);
    setLogoProgress(0);
    try {
      const data = await fileToOrgLogoDataUrl(file, setLogoProgress);
      if (!isOrgLogoDataUrl(data)) throw new Error("image-too-large");
      setLogoPreview(data);
      setLogoData(data);
      setLogoProgress(100);
      markDirty();
    } catch (error) {
      setLogoError(
        error instanceof Error && error.message === "image-too-large"
          ? "حجم تصویر پس از فشرده‌سازی هنوز زیاد است؛ تصویر ساده‌تری انتخاب کنید."
          : "خواندن این تصویر ممکن نشد؛ فایل PNG، JPEG، SVG یا WebP انتخاب کنید.",
      );
    } finally {
      setLogoUploading(false);
    }
  };

  const removeNewLogo = () => {
    setLogoData(null);
    setLogoPreview(settings.orgLogo);
    setLogoError(null);
    setRemoveLogo(false);
    if (logoInputRef.current) logoInputRef.current.value = "";
    markDirty();
  };

  const markLogoForRemoval = () => {
    setRemoveLogo(true);
    setLogoData(null);
    setLogoError(null);
    if (logoInputRef.current) logoInputRef.current.value = "";
    markDirty();
  };

  const undoRemoveLogo = () => {
    setRemoveLogo(false);
    markDirty();
  };

  const updateIntroBox = (
    id: string,
    patch: Partial<Pick<CampIntroBox, "title" | "description">>,
  ) => {
    setIntroBoxes((current) =>
      current.map((box) => (box.id === id ? { ...box, ...patch } : box)),
    );
    markIntroDirty();
  };

  const addIntroBox = () => {
    if (introBoxes.length >= CAMP_INTRO_MAX_BOXES) return;
    setIntroBoxes((current) => [
      ...current,
      { id: newIntroId(), title: "", description: "" },
    ]);
    markIntroDirty();
  };

  const removeIntroBox = (id: string) => {
    setIntroBoxes((current) => current.filter((box) => box.id !== id));
    markIntroDirty();
  };

  const moveIntroBox = (id: string, delta: -1 | 1) => {
    setIntroBoxes((current) => {
      const at = current.findIndex((box) => box.id === id);
      const next = at + delta;
      if (at < 0 || next < 0 || next >= current.length) return current;
      const reordered = [...current];
      [reordered[at], reordered[next]] = [reordered[next], reordered[at]];
      return reordered;
    });
    markIntroDirty();
  };

  const updateGalleryCaption = (id: string, caption: string) => {
    setGallery((current) =>
      current.map((image) => (image.id === id ? { ...image, caption } : image)),
    );
    markIntroDirty();
  };

  const removeGalleryImage = (id: string) => {
    setGallery((current) => current.filter((image) => image.id !== id));
    markIntroDirty();
  };

  const moveGalleryImage = (id: string, delta: -1 | 1) => {
    setGallery((current) => {
      const at = current.findIndex((image) => image.id === id);
      const next = at + delta;
      if (at < 0 || next < 0 || next >= current.length) return current;
      const reordered = [...current];
      [reordered[at], reordered[next]] = [reordered[next], reordered[at]];
      return reordered;
    });
    markIntroDirty();
  };

  const galleryRemaining = Math.max(
    0,
    CAMP_GALLERY_MAX_IMAGES - gallery.length,
  );

  const openGalleryModal = () => {
    setGalleryError(null);
    setModalFiles([]);
    setModalCaption("");
    setGalleryModalOpen(true);
  };

  const addModalFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter((file) =>
      /^image\/(png|jpeg|webp)$/.test(file.type),
    );
    if (incoming.length === 0) {
      setGalleryError("فقط فایل‌های PNG، JPEG یا WebP پذیرفته می‌شوند.");
      return;
    }
    setGalleryError(null);
    setModalFiles((current) =>
      [...current, ...incoming].slice(0, galleryRemaining),
    );
  };

  const submitGalleryUpload = async () => {
    const selected = modalFiles.slice(0, galleryRemaining);
    if (selected.length === 0) return;
    const caption = modalCaption.trim();
    setGalleryError(null);
    setGalleryUploading(true);
    setGalleryProgress({ done: 0, total: selected.length });
    try {
      const prepared: CampGalleryImage[] = [];
      let failed = 0;
      for (let index = 0; index < selected.length; index += 1) {
        try {
          const src = await fileToSixteenNineDataUrl(selected[index]);
          prepared.push({ id: newIntroId(), src, caption });
        } catch {
          failed += 1;
        }
        setGalleryProgress({ done: index + 1, total: selected.length });
      }
      if (prepared.length > 0) {
        setGallery((current) =>
          [...current, ...prepared].slice(0, CAMP_GALLERY_MAX_IMAGES),
        );
        markIntroDirty();
      }
      if (failed > 0 || modalFiles.length > selected.length) {
        setGalleryError(
          failed > 0
            ? `خواندن ${toPersianDigits(failed)} تصویر ممکن نشد؛ فقط فایل‌های PNG، JPEG یا WebP با حجم مناسب پذیرفته می‌شوند.`
            : `فقط ${toPersianDigits(selected.length)} تصویر اضافه شد؛ حداکثر ${toPersianDigits(CAMP_GALLERY_MAX_IMAGES)} تصویر مجاز است.`,
        );
        setModalFiles([]);
      } else {
        setModalFiles([]);
        setModalCaption("");
        setGalleryModalOpen(false);
      }
    } finally {
      setGalleryUploading(false);
      setGalleryProgress({ done: 0, total: 0 });
    }
  };

  return (
    <div>
      <PageHeader title="تنظیمات سامانه" />

      {/* Below desktop, the settings cards fold into a section switcher: the
          chosen form opens directly under the grid instead of jumping away.
          Desktop shows every section in its original two-column layout. */}
      <nav
        aria-label="بخش‌های تنظیمات"
        className="mb-4 grid grid-cols-2 gap-2 lg:hidden"
      >
        {mobileSections.map((item) => {
          const active = mobileSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setMobileSection((current) =>
                  current === item.id ? null : item.id,
                )
              }
              aria-expanded={active}
              aria-controls={`settings-${item.id}`}
              className={cn(
                "flex min-h-11 items-center justify-between gap-1 rounded-xl border px-3 py-2 text-[0.6875rem] font-bold shadow-card transition-colors",
                active
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-ink-200 bg-card text-ink-700 hover:border-brand-300 hover:text-brand-800",
              )}
            >
              {item.label}
              <Icon
                name="chevron-down"
                className={cn(
                  "h-3.5 w-3.5 shrink-0 transition-transform",
                  active ? "rotate-180 text-white/80" : "text-ink-400",
                )}
              />
            </button>
          );
        })}
      </nav>

      {actionData?.ok ? (
        <Toast key={toastKey(actionData)} tone="success">
          {actionData.message}
        </Toast>
      ) : actionData && !actionData.ok ? (
        <Toast
          key={toastKey(actionData)}
          tone="error"
          position="bottom-left"
          autoHideMs={7000}
        >
          {actionData.error}
        </Toast>
      ) : null}

      {dirty ? (
        <Toast
          key="unsaved-settings"
          tone="warning"
          position="bottom-left"
          autoHideMs={0}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-bold">تغییرات تنظیمات ذخیره نشده است.</span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              icon="check"
              className="max-sm:h-11! max-sm:min-h-11! max-sm:gap-1! max-sm:px-1.5! max-sm:text-[0.625rem]! max-sm:[&_[data-icon]]:hidden"
              onClick={() => {
                const form = document.getElementById(
                  "settings-form",
                ) as HTMLFormElement | null;
                form?.requestSubmit();
              }}
            >
              ذخیره تنظیمات
            </Button>
          </span>
        </Toast>
      ) : null}

      {introDirty ? (
        <Toast
          key="unsaved-camp-intro"
          tone="warning"
          position="bottom-left"
          autoHideMs={0}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-bold">
              تغییرات معرفی کمپ مطالعاتی ذخیره نشده است.
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              icon="check"
              className="max-sm:h-11! max-sm:min-h-11! max-sm:gap-1! max-sm:px-1.5! max-sm:text-[0.625rem]! max-sm:[&_[data-icon]]:hidden"
              onClick={() => {
                const form = document.getElementById(
                  "camp-intro-form",
                ) as HTMLFormElement | null;
                form?.requestSubmit();
              }}
            >
              ذخیره تنظیمات
            </Button>
          </span>
        </Toast>
      ) : null}

      <Form
        id="settings-form"
        key={settingsKey}
        method="post"
        encType="multipart/form-data"
        onChange={markDirty}
        onInput={markDirty}
        onInvalid={(event) => {
          // A hidden mobile section must reveal itself when the browser
          // rejects one of its controls, otherwise saving fails silently.
          const target = event.target as HTMLElement | null;
          const holder = target?.closest<HTMLElement>(
            "[data-mobile-section]",
          );
          const section = holder?.dataset
            .mobileSection as MobileSettingsSection | undefined;
          if (!section) return;
          setMobileSection(section);
          window.requestAnimationFrame(() => target?.focus());
        }}
        className="grid gap-4 lg:grid-cols-2"
      >
        <div className="flex flex-col gap-4 max-lg:contents">
          <div
            data-mobile-section="basic"
            className={cn(
              "lg:contents",
              mobileSection !== "basic" && "max-lg:hidden",
            )}
          >
          <Card id="settings-basic" className="flex-auto scroll-mt-24 overflow-hidden">
            <CardHeader title="مشخصات سامانه" icon="home" />
            <div className="space-y-3.5 p-4 sm:p-5">
              <Field
                label="نام سامانه"
                htmlFor="campName"
                required
                error={fieldErrors?.campName}
              >
                <Input
                  id="campName"
                  name="campName"
                  defaultValue={settings.campName}
                  invalid={Boolean(fieldErrors?.campName)}
                  required
                />
              </Field>
              <Field
                label="منطقه زمانی"
                htmlFor="timezone"
                required
                error={fieldErrors?.timezone}
                hint="تاریخ و ساعت سرور بر اساس این منطقه محاسبه می‌شود."
              >
                <Select
                  id="timezone"
                  name="timezone"
                  defaultValue={settings.timezone}
                >
                  {TIMEZONE_OPTIONS.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="پایه‌های تحصیلی"
                htmlFor="grades"
                required
                error={fieldErrors?.grades}
                hint="هر پایه در یک خط یا جدا شده با کاما."
              >
                <Textarea
                  id="grades"
                  name="grades"
                  defaultValue={settings.grades.join("\n")}
                  rows={5}
                  invalid={Boolean(fieldErrors?.grades)}
                />
              </Field>

              <div className="border-t border-ink-100 pt-3.5">
                <p className="mb-3 text-[0.6875rem] font-bold text-ink-500">
                  سازمان صادرکننده کارت عضویت
                </p>
                <div className="space-y-3.5">
                  <Field
                    label="نام سازمان"
                    htmlFor="orgName"
                    required
                    error={fieldErrors?.orgName}
                    hint="در گوشهٔ چپ کارت عضویت چاپ می‌شود."
                  >
                    <Input
                      id="orgName"
                      name="orgName"
                      defaultValue={settings.orgName}
                      required
                      invalid={Boolean(fieldErrors?.orgName)}
                    />
                  </Field>
                  <Field
                    label="لوگوی سازمان"
                    htmlFor="orgLogo"
                    hint="PNG، JPEG، SVG یا WebP؛ تصویر به‌طور خودکار فشرده و برای کارت عضویت آماده می‌شود."
                  >
                    <input
                      ref={logoInputRef}
                      id="orgLogo"
                      type="file"
                      accept={ORG_LOGO_ACCEPTED_TYPES.join(",")}
                      onChange={handleLogoSelect}
                      disabled={logoUploading}
                      className="block w-full text-[0.6875rem] text-ink-600 disabled:cursor-wait disabled:opacity-60 file:me-3 file:rounded-lg file:border file:border-ink-200 file:bg-card file:px-3 file:py-2 file:text-[0.6875rem] file:font-semibold file:text-ink-700 hover:file:bg-ink-50"
                    />
                    {logoUploading ? (
                      <Progress
                        value={logoProgress}
                        label="در حال فشرده‌سازی لوگو…"
                        showValue
                        size="sm"
                        className="mt-2"
                      />
                    ) : null}
                    {logoError ? (
                      <p
                        role="alert"
                        className="mt-1.5 text-[0.6875rem] font-medium text-danger-600"
                      >
                        {logoError}
                      </p>
                    ) : null}
                  </Field>
                  <div className="rounded-xl border border-ink-200 bg-ink-50/60 p-3">
                    <p className="mb-2 text-[0.6875rem] font-bold text-ink-600">
                      پیش‌نمایش لوگو
                    </p>
                    {logoPreview && !removeLogo ? (
                      <div className="flex items-center gap-3">
                        <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink-200 bg-white p-2">
                          <img
                            src={logoPreview}
                            alt="پیش‌نمایش لوگوی سازمان"
                            className="h-full w-full object-contain"
                          />
                        </span>
                        <div className="min-w-0 text-[0.6875rem] leading-5 text-ink-500">
                          <p className="font-semibold text-ink-700">
                            لوگوی سازمان
                          </p>
                          <p>در گوشهٔ چپ کارت عضویت نمایش داده می‌شود.</p>
                          {logoData ? (
                            <p className="mt-0.5 font-semibold text-brand-700">
                              تصویر جدید — فشرده‌سازی شد و پس از ذخیره اعمال
                              می‌شود.
                            </p>
                          ) : logoPreview !== settings.orgLogo ? (
                            <p className="mt-0.5 font-semibold text-brand-700">
                              تصویر جدید — پس از ذخیره اعمال می‌شود.
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : (
                      <div className="flex h-20 items-center justify-center rounded-xl border border-dashed border-ink-300 bg-card px-3 text-center text-[0.6875rem] text-ink-500">
                        {removeLogo && settings.orgLogo
                          ? "لوگوی فعلی پس از ذخیره حذف می‌شود."
                          : "هنوز لوگویی ثبت نشده است."}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {logoData ? (
                      <DangerHoverButton
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-danger-600"
                        onClick={removeNewLogo}
                      >
                        <Icon name="trash" className="h-4 w-4" />
                        حذف تصویر جدید
                      </DangerHoverButton>
                    ) : settings.orgLogo && !removeLogo ? (
                      <DangerHoverButton
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-danger-600"
                        onClick={markLogoForRemoval}
                      >
                        <Icon name="trash" className="h-4 w-4" />
                        حذف لوگوی فعلی
                      </DangerHoverButton>
                    ) : null}
                    {removeLogo && settings.orgLogo ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={undoRemoveLogo}
                      >
                        بازگردانی لوگوی فعلی
                      </Button>
                    ) : null}
                  </div>
                  <input
                    type="hidden"
                    name="removeOrgLogo"
                    value={removeLogo ? "on" : ""}
                  />
                  <input
                    type="hidden"
                    name="orgLogoData"
                    value={logoData ?? ""}
                  />
                  <input
                    type="hidden"
                    name="orgLogoExisting"
                    value={settings.orgLogo ?? ""}
                  />
                </div>
              </div>
            </div>
          </Card>
          </div>
        </div>

        <div className="flex flex-col gap-4 max-lg:contents">
          <div
            data-mobile-section="halls"
            className={cn(
              "lg:contents",
              mobileSection !== "halls" && "max-lg:hidden",
            )}
          >
          <Card
            id="settings-halls"
            className="flex-auto min-h-fit scroll-mt-24"
            data-tour-id="settings-halls"
          >
            <CardHeader
              title="دسترسی سالن‌ها"
              description="با غیر فعال کردن هر یک از سالن ها، انتخاب صندلی در آنها غیرفعال می شود."
              icon="seat"
            />
            <div className="flex flex-col divide-y divide-ink-100">
              {SEAT_HALLS.map((hall) => {
                const disabled = disabledHalls.includes(hall.id);
                return (
                  <label
                    key={hall.id}
                    className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-ink-50/60 sm:px-5"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset",
                          disabled
                            ? "bg-danger-50 text-danger-600 ring-danger-200"
                            : "bg-brand-50 text-brand-700 ring-brand-100",
                        )}
                      >
                        <Icon name="seat" className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-ink-800">
                          {hall.name}
                        </span>
                        <span
                          className={cn(
                            "mt-0.5 block text-[0.625rem]",
                            disabled ? "text-danger-600" : "text-ink-500",
                          )}
                        >
                          {disabled
                            ? "انتخاب صندلی بسته است"
                            : "باز برای انتخاب صندلی"}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "hidden rounded-full px-2 py-0.5 text-[0.625rem] font-bold ring-1 ring-inset sm:inline-flex",
                          disabled
                            ? "bg-danger-50 text-danger-700 ring-danger-200"
                            : "bg-success-50 text-success-700 ring-success-200",
                        )}
                      >
                        {disabled ? "غیرفعال" : "فعال"}
                      </span>
                      <input
                        type="checkbox"
                        name="disabledSeatHalls"
                        value={hall.id}
                        checked={disabled}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setDisabledHalls((current) =>
                            checked
                              ? [...new Set([...current, hall.id])]
                              : current.filter((id) => id !== hall.id),
                          );
                        }}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          "relative inline-flex h-5 w-9 items-center rounded-full transition",
                          disabled ? "bg-danger-500" : "bg-ink-300",
                        )}
                      >
                        <span
                          className={cn(
                            "absolute h-4 w-4 rounded-full bg-card shadow transition-all",
                            disabled ? "start-4" : "start-0.5",
                          )}
                        />
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </Card>
          </div>

          <div
            data-mobile-section="security"
            className={cn(
              "lg:contents",
              mobileSection !== "security" && "max-lg:hidden",
            )}
          >
          <Card
            id="settings-security"
            className="flex-auto min-h-fit scroll-mt-24 overflow-hidden"
            data-tour-id="settings-approval"
          >
            <CardHeader title="امنیت و نشست‌ها" icon="shield" />
            <div className="border-b border-ink-100 px-4 py-3 sm:px-5">
              {/* The action reads `=== "true"`, so the value travels in its own
                  hidden field — the switch is type="button" and never submits. */}
              <input
                type="hidden"
                name="requireAttendanceApproval"
                value={approvalRequired ? "true" : "false"}
              />
              <div className="flex items-start gap-3 text-xs">
                <GooSwitch
                  checked={approvalRequired}
                  onCheckedChange={(checked) => {
                    setApprovalRequired(checked);
                    markDirty();
                  }}
                  size="md"
                  className="mt-0.5 shrink-0"
                  aria-label="الزام تایید ورود و خروج توسط مدیر"
                />
                <div className="min-w-0">
                  <span className="block font-bold text-ink-800">
                    الزام تایید ورود و خروج توسط مدیر
                  </span>
                  <span className="mt-1 block leading-5 text-ink-500">
                    ورود و خروج اعضا تا زمان بررسی مدیر، نهایی و در فهرست حاضران
                    نمایش داده نمی‌شود.
                  </span>
                </div>
              </div>
            </div>
            <div className="grid gap-3.5 p-4 sm:grid-cols-2 sm:p-5">
              <Field
                label="اعتبار ورود اعضا (روز)"
                htmlFor="studentSessionDays"
                error={fieldErrors?.studentSessionDays}
              >
                <NumericInput
                  id="studentSessionDays"
                  name="studentSessionDays"
                  min={1}
                  max={90}
                  maxLength={2}
                  defaultValue={settings.studentSessionDays}
                />
              </Field>
              <Field
                label="اعتبار ورود مدیر (ساعت)"
                htmlFor="adminSessionHours"
                error={fieldErrors?.adminSessionHours}
              >
                <NumericInput
                  id="adminSessionHours"
                  name="adminSessionHours"
                  min={1}
                  max={720}
                  maxLength={3}
                  defaultValue={settings.adminSessionHours}
                />
              </Field>
            </div>
          </Card>
          </div>

          <div
            data-mobile-section="public"
            className={cn(
              "lg:contents",
              mobileSection !== "public" && "max-lg:hidden",
            )}
          >
          <Card
            id="settings-public"
            className="flex-auto min-h-fit scroll-mt-24 overflow-hidden"
            data-tour-id="settings-public"
          >
            <CardHeader
              title="صفحه عمومی"
              description="نمایش یا پنهان‌کردن بخش‌های صفحه اصلی برای همه بازدیدکنندگان"
              icon="eye"
            />
            <div className="divide-y divide-ink-100">
              <input
                type="hidden"
                name="showPublicAttendance"
                value={showAttendance ? "true" : "false"}
              />
              <div className="flex items-start gap-3 px-4 py-3.5 text-xs sm:px-5">
                <GooSwitch
                  checked={showAttendance}
                  onCheckedChange={(checked) => {
                    setShowAttendance(checked);
                    markDirty();
                  }}
                  size="md"
                  className="mt-0.5 shrink-0"
                  aria-label="نمایش فهرست حاضرین امروز در صفحه اصلی"
                />
                <div className="min-w-0">
                  <span className="block font-bold text-ink-800">
                    فهرست حاضرین امروز
                  </span>
                  <span className="mt-1 block leading-5 text-ink-500">
                    فهرست اعضایی که امروز ورود تاییدشده دارند در صفحه اصلی نمایش
                    داده می‌شود.
                  </span>
                </div>
              </div>
              <input
                type="hidden"
                name="showPublicSeats"
                value={showSeats ? "true" : "false"}
              />
              <div className="flex items-start gap-3 px-4 py-3.5 text-xs sm:px-5">
                <GooSwitch
                  checked={showSeats}
                  onCheckedChange={(checked) => {
                    setShowSeats(checked);
                    markDirty();
                  }}
                  size="md"
                  className="mt-0.5 shrink-0"
                  aria-label="نمایش چیدمان صندلی‌های سالن در صفحه اصلی"
                />
                <div className="min-w-0">
                  <span className="block font-bold text-ink-800">
                    چیدمان صندلی‌های سالن
                  </span>
                  <span className="mt-1 block leading-5 text-ink-500">
                    نقشه صندلی‌ها و وضعیت حاضر/رزرو آن‌ها در صفحه اصلی نمایش
                    داده می‌شود.
                  </span>
                </div>
              </div>
            </div>
          </Card>
          </div>
        </div>

        <div
          data-mobile-section="hours"
          className={cn(
            "lg:contents",
            mobileSection !== "hours" && "max-lg:hidden",
          )}
        >
        <Card
          id="settings-hours"
          className="scroll-mt-24 overflow-hidden lg:col-span-2"
          data-tour-id="settings-workhours"
        >
          <CardHeader title="ساعت کاری" icon="clock" />
          <div className="divide-y divide-ink-100">
            {WORK_DAYS.map((day) => {
              const value = settings.workHours[day.key];
              return (
                <div
                  key={day.key}
                  className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 sm:px-5"
                >
                  <div className="flex items-center justify-between gap-2 sm:contents">
                    <label className="flex items-center gap-2 text-xs font-bold text-ink-800 sm:min-w-24">
                      <input
                        type="checkbox"
                        name={`wh_${day.key}_enabled`}
                        defaultChecked={value?.enabled}
                        className="h-4 w-4 accent-brand-600"
                      />
                      {day.label}
                    </label>
                    <span className="text-[0.625rem] font-medium text-ink-500 sm:order-last sm:ms-auto">
                      <span className="sm:hidden">
                        {value?.enabled ? "فعال" : "غیرفعال"}
                      </span>
                      <span className="hidden sm:inline">
                        {value?.enabled
                          ? "روز فعال — ثبت عضو مجاز است"
                          : "روز غیرفعال — ثبت عضو بسته است"}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-ink-50/70 px-2.5 py-1.5 sm:contents sm:bg-transparent sm:p-0">
                    <div className="flex items-center gap-1.5 sm:contents">
                      <span className="text-[0.625rem] font-semibold text-ink-500 sm:text-[0.6875rem] sm:font-normal">
                        از
                      </span>
                      <TimeInput24
                        compact
                        name={`wh_${day.key}_start`}
                        value={workDraft[day.key].start}
                        onChange={(next) =>
                          setWorkDraft((draft) => ({
                            ...draft,
                            [day.key]: { ...draft[day.key], start: next },
                          }))
                        }
                        ariaLabel={`${day.label} — شروع`}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 sm:contents">
                      <span className="text-[0.625rem] font-semibold text-ink-500 sm:text-[0.6875rem] sm:font-normal">
                        تا
                      </span>
                      <TimeInput24
                        compact
                        name={`wh_${day.key}_end`}
                        value={workDraft[day.key].end}
                        onChange={(next) =>
                          setWorkDraft((draft) => ({
                            ...draft,
                            [day.key]: { ...draft[day.key], end: next },
                          }))
                        }
                        ariaLabel={`${day.label} — پایان`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {fieldErrors?.workHours ? (
            <p className="border-t border-danger-100 bg-danger-50 px-4 py-2 text-[0.6875rem] font-medium text-danger-700">
              {fieldErrors.workHours}
            </p>
          ) : null}
        </Card>
        </div>

        <div
          className={cn(
            "flex justify-end lg:col-span-2",
            (mobileSection === "intro" ||
              mobileSection === "print" ||
              mobileSection === "cleanup" ||
              mobileSection === null) &&
              "max-lg:hidden",
          )}
        >
          <Button type="submit" icon="check" size="lg">
            ذخیره تنظیمات
          </Button>
        </div>
      </Form>

      <div
        data-mobile-section="intro"
        className={cn(
          "lg:contents",
          mobileSection !== "intro" && "max-lg:hidden",
        )}
      >
      <Card
        id="settings-intro"
        className="mt-4 scroll-mt-24 overflow-hidden"
        data-tour-id="settings-camp-intro"
      >
        <CardHeader
          title="معرفی کمپ مطالعاتی"
          description="باکس‌ها و تصاویر اسلایدر بخش معرفی کمپ در صفحه اصلی"
          icon="spark"
          action={
            introDirty ? (
              <span className="rounded-full bg-warning-50 px-2 py-0.5 text-[0.625rem] font-bold text-warning-800 ring-1 ring-inset ring-warning-200">
                تغییرات ذخیره نشده
              </span>
            ) : undefined
          }
        />
        <Form
          id="camp-intro-form"
          method="post"
          className="space-y-4 p-4 sm:p-5"
        >
          <input type="hidden" name="intent" value="campIntro" />
          <input type="hidden" name="boxes" value={boxesJson} />
          <input type="hidden" name="gallery" value={galleryJson} />

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-bold text-ink-800">
                    باکس‌های معرفی
                  </p>
                  <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[0.625rem] font-bold text-ink-500">
                    {toPersianDigits(introBoxes.length)} /{" "}
                    {toPersianDigits(CAMP_INTRO_MAX_BOXES)}
                  </span>
                </div>
                <p className="mt-0.5 text-[0.6875rem] leading-5 text-ink-500">
                  عنوان و توضیحات را ویرایش کنید؛ با فلش‌های کنار هر باکس ترتیب
                  را عوض کنید. باکس‌های بلندتر در صفحه اصلی عرض بیشتری می‌گیرند.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon="plus"
                onClick={addIntroBox}
                disabled={introBoxes.length >= CAMP_INTRO_MAX_BOXES}
              >
                افزودن باکس
              </Button>
            </div>
            {introBoxes.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-ink-300 bg-ink-50 px-4 py-6 text-center text-[0.6875rem] text-ink-500">
                هنوز باکسی ثبت نشده است. با دکمهٔ «افزودن باکس» اولین باکس را
                بسازید.
              </div>
            ) : (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {introBoxes.map((box, index) => (
                  <div
                    key={box.id}
                    className="rounded-xl border border-ink-200 bg-ink-50/40 p-3"
                  >
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-[0.625rem] font-bold text-brand-700">
                          باکس {toPersianDigits(index + 1)}
                        </span>
                        <span className="text-[0.625rem] font-medium text-ink-500">
                          {isCampIntroBoxWide(box) ? "عریض" : "معمولی"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <ReorderButtons
                          index={index}
                          count={introBoxes.length}
                          onMove={(delta) => moveIntroBox(box.id, delta)}
                        />
                        <DangerHoverButton
                          type="button"
                          size="xs"
                          className="text-danger-600"
                          onClick={() => removeIntroBox(box.id)}
                          aria-label={`حذف باکس ${toPersianDigits(index + 1)}`}
                        >
                          <Icon name="trash" className="h-4 w-4" />
                          حذف
                        </DangerHoverButton>
                      </div>
                    </div>
                    <div className="space-y-2.5">
                      <Field
                        label="عنوان"
                        htmlFor={`intro-box-title-${box.id}`}
                      >
                        <Input
                          id={`intro-box-title-${box.id}`}
                          value={box.title}
                          onChange={(event) =>
                            updateIntroBox(box.id, {
                              title: event.target.value,
                            })
                          }
                          placeholder="مثلاً حضور هوشمند"
                          maxLength={100}
                          required
                        />
                      </Field>
                      <Field
                        label="توضیحات"
                        htmlFor={`intro-box-desc-${box.id}`}
                      >
                        <Textarea
                          id={`intro-box-desc-${box.id}`}
                          value={box.description}
                          onChange={(event) =>
                            updateIntroBox(box.id, {
                              description: event.target.value,
                            })
                          }
                          placeholder="توضیح کوتاه و واضح دربارهٔ این بخش"
                          rows={3}
                          maxLength={600}
                          required
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-ink-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-bold text-ink-800">
                    تصاویر اسلایدر
                  </p>
                  <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[0.625rem] font-bold text-ink-500">
                    {toPersianDigits(gallery.length)} /{" "}
                    {toPersianDigits(CAMP_GALLERY_MAX_IMAGES)}
                  </span>
                </div>
                <p className="mt-0.5 text-[0.6875rem] leading-5 text-ink-500">
                  تصاویر به‌صورت خودکار با نسبت ۱۶:۹ برش داده می‌شوند و در
                  اسلایدر صفحه اصلی نشان داده می‌شوند. ترتیب و توضیح هر تصویر را
                  می‌توانید پایین تغییر دهید.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon="plus"
                onClick={openGalleryModal}
                disabled={galleryRemaining === 0}
              >
                افزودن تصویر
              </Button>
            </div>
            {gallery.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-ink-300 bg-ink-50 px-4 py-6 text-center text-[0.6875rem] text-ink-500">
                هنوز تصویری اضافه نشده است.
              </div>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {gallery.map((image, index) => (
                  <div
                    key={image.id}
                    className="overflow-hidden rounded-xl border border-ink-200 bg-card"
                  >
                    <div className="relative aspect-video bg-ink-100">
                      <img
                        src={image.src}
                        alt={
                          image.caption.trim() ||
                          `تصویر ${toPersianDigits(index + 1)} کمپ`
                        }
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-x-2 top-2 flex items-center justify-between gap-2">
                        <span className="rounded-lg border border-ink-200 bg-card/95 px-2 py-0.5 text-[0.625rem] font-bold text-ink-700">
                          {toPersianDigits(index + 1)}
                        </span>
                        <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-card/95 p-0.5 shadow-sm">
                          <ReorderButtons
                            index={index}
                            count={gallery.length}
                            onMove={(delta) =>
                              moveGalleryImage(image.id, delta)
                            }
                          />
                          <Button
                            type="button"
                            variant="danger"
                            size="xs"
                            icon="trash"
                            className="h-7! px-2!"
                            onClick={() => removeGalleryImage(image.id)}
                            aria-label={`حذف تصویر ${toPersianDigits(index + 1)}`}
                          >
                            حذف
                          </Button>
                        </div>
                      </div>
                    </div>
                    <div className="p-2.5">
                      <Field
                        label="متن زیر تصویر"
                        htmlFor={`campGalleryCaption-${image.id}`}
                        hint="خالی بگذارید تا متنی زیر تصویر نمایش داده نشود."
                      >
                        <Input
                          id={`campGalleryCaption-${image.id}`}
                          value={image.caption}
                          onChange={(event) =>
                            updateGalleryCaption(image.id, event.target.value)
                          }
                          placeholder="بدون متن"
                          maxLength={300}
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-4">
            <p className="text-[0.625rem] text-ink-500">
              {toPersianDigits(introBoxes.length)} باکس •{" "}
              {toPersianDigits(gallery.length)} تصویر
            </p>
            <Button
              type="submit"
              icon="check"
              size="md"
              loading={galleryUploading}
            >
              ذخیره تنظیمات
            </Button>
          </div>
        </Form>
      </Card>
      </div>

      <Modal
        open={galleryModalOpen}
        onClose={() => {
          if (galleryUploading) return;
          setGalleryModalOpen(false);
          setGalleryError(null);
        }}
        busy={galleryUploading}
        title="افزودن تصویر به اسلایدر"
        description={`تصاویر به نسبت ۱۶:۹ برش می‌خورند • ${toPersianDigits(galleryRemaining)} جای خالی`}
        footer={
          <>
            <DangerHoverButton
              type="button"
              onClick={() => setGalleryModalOpen(false)}
              disabled={galleryUploading}
            >
              انصراف
            </DangerHoverButton>
            <Button
              type="button"
              icon="plus"
              loading={galleryUploading}
              disabled={modalFiles.length === 0 || galleryRemaining === 0}
              onClick={() => void submitGalleryUpload()}
            >
              افزودن تصاویر
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              if (!galleryUploading) setGalleryDragActive(true);
            }}
            onDragLeave={(event) => {
              if (
                !event.currentTarget.contains(
                  event.relatedTarget as Node | null,
                )
              ) {
                setGalleryDragActive(false);
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              setGalleryDragActive(false);
              if (!galleryUploading) addModalFiles(event.dataTransfer.files);
            }}
            className={cn(
              "rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
              galleryDragActive
                ? "border-brand-500 bg-brand-50"
                : "border-ink-300 bg-ink-50/60",
            )}
          >
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-700">
              <Icon name="plus" className="h-4 w-4" />
            </span>
            <p className="mt-2 text-xs font-bold text-ink-800">
              تصاویر را اینجا رها کنید
            </p>
            <p className="mt-0.5 text-[0.6875rem] text-ink-500">
              PNG، JPEG یا WebP — حداکثر {toPersianDigits(galleryRemaining)}{" "}
              تصویر
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center justify-center rounded-[10px] border border-ink-300 bg-card px-3 py-2 text-[0.6875rem] font-bold text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-cypress-600">
              <input
                id="campGalleryUpload"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                disabled={galleryUploading || galleryRemaining === 0}
                onChange={(event) => {
                  addModalFiles(event.target.files ?? []);
                  event.target.value = "";
                }}
                className="sr-only"
              />
              <Icon name="plus" className="me-1.5 h-3.5 w-3.5" />
              انتخاب تصویر
            </label>
          </div>

          {modalFiles.length > 0 ? (
            <ul className="space-y-1.5 rounded-xl border border-ink-200 bg-ink-50/60 p-2.5">
              {modalFiles.map((file, index) => (
                <li
                  key={`${file.name}-${index}`}
                  className="flex items-center gap-2 text-[0.6875rem] text-ink-700"
                >
                  <Icon
                    name="check"
                    className="h-3.5 w-3.5 shrink-0 text-success-600"
                  />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {file.name}
                  </span>
                  <button
                    type="button"
                    disabled={galleryUploading}
                    onClick={() =>
                      setModalFiles((current) =>
                        current.filter((_, at) => at !== index),
                      )
                    }
                    aria-label={`حذف ${file.name}`}
                    className="rounded p-1 text-ink-500 hover:text-danger-600 disabled:opacity-50"
                  >
                    <Icon name="x" className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <Field
            label="توضیحات (اختیاری)"
            htmlFor="campGalleryUploadCaption"
            hint="برای تصاویر انتخاب‌شده در این آپلود ثبت می‌شود؛ بعداً می‌توانید توضیح هر تصویر را جداگانه ویرایش کنید."
          >
            <Input
              id="campGalleryUploadCaption"
              value={modalCaption}
              onChange={(event) => setModalCaption(event.target.value)}
              placeholder="مثلاً سالن مطالعه مرکزی"
              maxLength={300}
              disabled={galleryUploading}
            />
          </Field>

          {galleryUploading ? (
            <Progress
              value={galleryProgress.done}
              max={galleryProgress.total || 1}
              label="در حال آماده‌سازی تصاویر…"
              showValue
              size="sm"
            />
          ) : null}
          {galleryError ? (
            <Toast
              key={toastKey(galleryError)}
              tone="error"
              position="bottom-left"
              autoHideMs={7000}
            >
              {galleryError}
            </Toast>
          ) : null}
        </div>
      </Modal>

      <div
        data-mobile-section="print"
        className={cn(
          "lg:contents",
          mobileSection !== "print" && "max-lg:hidden",
        )}
      >
      <Card className="mt-4 overflow-hidden">
        <CardHeader title="چاپ و خروجی" icon="printer" />
        <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
          <div className="rounded-xl border border-ink-200 p-3">
            <p className="text-xs font-bold text-ink-800">
              کارت عضویت اعضای فعال
            </p>
            <div className="mt-3">
              <LinkButton
                to="/admin/cards"
                icon="printer"
                variant="outline"
                size="sm"
              >
                چاپ کارت عضویت
              </LinkButton>
            </div>
          </div>
          <div className="rounded-xl border border-ink-200 p-3">
            <p className="text-xs font-bold text-ink-800">چینش صندلیها</p>
            <div className="mt-3">
              <LinkButton
                to="/admin/seats/print"
                icon="printer"
                variant="outline"
                size="sm"
              >
                چاپ چینش صندلیها
              </LinkButton>
            </div>
          </div>
        </div>
      </Card>
      </div>

      {isPrimary ? (
        <div
          data-mobile-section="cleanup"
          className={cn(
            "lg:contents",
            mobileSection !== "cleanup" && "max-lg:hidden",
          )}
        >
          <CleanupSection students={students} counts={counts} />
        </div>
      ) : null}
    </div>
  );
}

type CleanupResponse = ActionResult & { purged?: boolean; deleted?: number };

const CLEANUP_KINDS: Array<{
  key: PurgeKind;
  label: string;
  description: string;
  icon: "card" | "clock" | "users";
}> = [
  {
    key: "payments",
    label: "پرداخت‌ها",
    description: "همه رکوردهای پرداخت یک عضو یا همه اعضا",
    icon: "card",
  },
  {
    key: "attendance",
    label: "حضور و غیاب",
    description: "همه رکوردهای ورود و خروج یک عضو یا همه اعضا",
    icon: "clock",
  },
  {
    key: "students",
    label: "اعضا",
    description: "حذف عضو همراه با پرداخت‌ها و سوابق حضور او",
    icon: "users",
  },
];

function CleanupSection({
  students,
  counts,
}: {
  students: Array<{
    id: string;
    firstName: string;
    lastName: string;
    seatNo: number;
    isActive: boolean;
  }>;
  counts: Record<PurgeKind, number>;
}) {
  const fetcher = useFetcher<CleanupResponse>();
  const revalidator = useRevalidator();
  const [kind, setKind] = useState<PurgeKind>("payments");
  const [studentId, setStudentId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [message, setMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const busy = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data?.ok) {
      setMessage({
        tone: "success",
        text: fetcher.data.message ?? "رکوردهای انتخاب‌شده حذف شدند.",
      });
      setConfirmOpen(false);
      revalidator.revalidate();
    }
  }, [fetcher.data]);

  const selected =
    CLEANUP_KINDS.find((item) => item.key === kind) ?? CLEANUP_KINDS[0];
  const targetName = studentId
    ? students.find((student) => student.id === studentId)
    : null;
  const targetLabel = targetName
    ? `${targetName.firstName} ${targetName.lastName}`
    : "همه اعضا";

  return (
    <Card
      className="mt-4 overflow-hidden border-danger-200"
      data-tour-id="settings-cleanup"
    >
      <CardHeader
        title="حذف داده‌ها"
        description="حذف دسته‌ای رکوردها؛ این عملیات قابل بازگشت نیست."
        icon="trash"
      />
      <div className="space-y-3.5 p-4 sm:p-5">
        {message ? (
          <Toast
            key={toastKey(message)}
            tone={message.tone === "success" ? "success" : "error"}
            position="bottom-left"
            autoHideMs={message.tone === "success" ? 4500 : 7000}
          >
            {message.text}
          </Toast>
        ) : null}
        {fetcher.data && !fetcher.data.ok ? (
          <Toast
            key={toastKey(fetcher.data)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {fetcher.data.error}
          </Toast>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-3">
          {CLEANUP_KINDS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setKind(item.key)}
              className={
                kind === item.key
                  ? "rounded-xl border-2 border-danger-400 bg-danger-50 p-3 text-right"
                  : "rounded-xl border border-ink-200 bg-card p-3 text-right transition hover:border-danger-300"
              }
            >
              <span className="flex items-center gap-1.5 text-xs font-bold text-ink-800">
                <Icon name={item.icon} className="h-4 w-4" />
                {item.label}
                <span className="ms-auto rounded-full bg-card px-2 py-0.5 text-[0.625rem] font-bold text-ink-500 ring-1 ring-ink-200">
                  {toPersianDigits(counts[item.key])}
                </span>
              </span>
              <span className="mt-1 block text-[0.625rem] leading-5 text-ink-500">
                {item.description}
              </span>
            </button>
          ))}
        </div>

        <Field label="محدوده حذف" htmlFor="cleanup-student">
          <Combobox
            id="cleanup-student"
            options={[
              { value: "", label: "همه اعضا" },
              ...students.map((student) => ({
                value: student.id,
                label: `${student.firstName} ${student.lastName} — صندلی ${toPersianDigits(student.seatNo)}${
                  student.isActive ? "" : " (غیرفعال)"
                }`,
              })),
            ]}
            value={studentId}
            onChange={setStudentId}
            placeholder="همه اعضا"
            emptyText="عضوی پیدا نشد"
            strict
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger-50/60 px-3 py-2.5">
          <p className="text-[0.6875rem] leading-6 text-danger-700">
            {selected.label} • {targetLabel} • {toPersianDigits(counts[kind])}{" "}
            رکورد
          </p>
          <Button
            type="button"
            variant="danger"
            size="sm"
            icon="trash"
            onClick={() => setConfirmOpen(true)}
            disabled={
              students.length === 0 &&
              kind !== "payments" &&
              kind !== "attendance"
            }
          >
            حذف
          </Button>
        </div>

        <p className="text-[0.625rem] leading-5 text-ink-500">
          برای حذف یک رکورد خاص از صفحه همان بخش (پرداخت‌ها یا حضور) استفاده
          کنید.
        </p>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`حذف ${selected.label}`}
        description={targetLabel}
        footer={
          <>
            <DangerHoverButton
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={busy}
            >
              انصراف
            </DangerHoverButton>
            <Button
              type="button"
              variant="danger"
              loading={busy}
              icon="trash"
              onClick={() => {
                fetcher.submit(
                  { intent: "purge", kind, studentId },
                  { method: "post" },
                );
              }}
            >
              حذف قطعی
            </Button>
          </>
        }
      >
        <Alert tone="warning">
          {kind === "students"
            ? "تمام اطلاعات این عضو، پرداخت‌ها و سوابق حضورش برای همیشه حذف می‌شود."
            : "رکوردهای انتخاب‌شده برای همیشه حذف می‌شوند و قابل بازیابی نیستند."}
        </Alert>
        <p className="mt-3 text-xs leading-6 text-ink-600">
          {selected.label} • {targetLabel} • {toPersianDigits(counts[kind])}{" "}
          رکورد
        </p>
      </Modal>
    </Card>
  );
}
