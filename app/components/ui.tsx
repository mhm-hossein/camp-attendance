/**
 * Public surface for the shared UI kit. The implementation lives in `ui/`
 * so generic primitives stay separate from feature-specific pieces without
 * touching a single import in the routes.
 */
export { cn } from "./ui/cn";
export { buttonClass, Button, LinkButton } from "./ui/button";
export { BackButton } from "./ui/back-button";
export type { Variant, Size } from "./ui/button";
export { Card, CardHeader, MobileStatTable, Stat } from "./ui/card";
export {
  Field,
  Input,
  NumericInput,
  Select,
  Textarea,
  controlClass,
} from "./ui/field";
export { Badge } from "./ui/badge";
export type { Tone } from "./ui/badge";
export { Alert } from "./ui/alert";
export { Toast, toastKey } from "./ui/toast";
export {
  Spinner,
  Skeleton,
  SkeletonText,
  StatSkeleton,
  TableSkeleton,
  ListSkeleton,
  EmptyState,
  Steps,
} from "./ui/states";
export { PageHeader } from "./ui/page-header";
export { Carousel } from "./ui/carousel";
export { Banner } from "./ui/banner";
export type { BannerTone } from "./ui/banner";
export { PasswordInput, passwordStrength } from "./ui/password-input";
export { Progress } from "./ui/progress";
export { ChatMessage, ChatThread, ChatEventDivider } from "./ui/chat-message";
export { ChatAttachmentLinks } from "./ui/chat-attachments";
export { ChatComposer } from "./ui/chat-composer";
export { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";
export { NotificationInbox } from "./ui/notification-inbox";
export { Combobox } from "./ui/combobox";
export { Modal, ConfirmDialog, DestructiveDialog } from "./ui/dialog";
export { Tooltip } from "./ui/tooltip";
export type { TooltipProps } from "./ui/tooltip";
