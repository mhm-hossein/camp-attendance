import { Link } from "react-router";
import { buttonClass } from "./ui";
import { Icon } from "./icons";

/**
 * The default header actions for a visitor who has not signed in yet: the
 * «ورود به حساب» and «ثبت نام عضو جدید» buttons. Every signed-in header uses
 * the account dropdown (`UserMenu`) instead of loose buttons.
 */
export function GuestAuthButtons({
  hideLogin = false,
  hideRegister = false,
}: {
  /** Hides the login button (e.g. while already on the login screen). */
  hideLogin?: boolean;
  /** Hides the register button (e.g. while already on the register screen). */
  hideRegister?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      {hideLogin ? null : (
        <Link
          to="/login"
          aria-label="ورود به حساب"
          className={buttonClass({
            size: "sm",
            className:
              "h-11 w-11 justify-center gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-3",
          })}
        >
          <Icon name="login" className="h-4 w-4" />
          <span className="hidden sm:inline">ورود به حساب</span>
        </Link>
      )}
      {hideRegister ? null : (
        <Link
          to="/register"
          aria-label="ثبت نام عضو جدید"
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className:
              "h-11 w-11 justify-center gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-3",
          })}
        >
          <Icon name="user-plus" className="h-4 w-4" />
          <span className="hidden sm:inline">ثبت نام عضو جدید</span>
        </Link>
      )}
    </div>
  );
}
