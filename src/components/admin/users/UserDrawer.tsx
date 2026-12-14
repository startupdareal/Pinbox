"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type {
  DeleteAnswer,
  FeatureAnswer,
  OpenedUser,
  ResyncAnswer,
} from "@/app/admin/usuarios/actions";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Dialog } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { adminUsersCopy as copy } from "@/lib/admin-copy";
import {
  NO_DATA,
  formatCount,
  formatDate,
  formatErrorCode,
  formatSeen,
  formatSyncedAt,
  formatTime,
} from "@/lib/admin-format";
import { emailMatches, parseOpenUser } from "@/lib/admin-users";
import {
  FEATURES,
  FEATURE_KEY,
  featureCopy,
  type FeatureName,
  type Features,
} from "@/lib/features";
import { formatSavedTime } from "@/lib/time-saved";
import type { UserDetails } from "@/server/admin/users";
import { CloseIcon } from "../../icons";
import { AiStateText, GmailChip, aiName, displayName } from "./labels";

type Loaded = { id: string; opened: NonNullable<OpenedUser> };

/**
 * What the drawer asks the server: the page passes its server actions (actions.ts), and
 * the demo (/demo/admin) its own, on made-up accounts.
 */
export type UserActions = {
  openUser: (userId: string) => Promise<OpenedUser>;
  resyncUser: (userId: string) => Promise<ResyncAnswer>;
  deleteUser: (userId: string, typedEmail: string) => Promise<DeleteAnswer>;
  setUserFeature: (
    userId: string,
    feature: FeatureName,
    enabled: boolean,
  ) => Promise<FeatureAnswer>;
};

/** Takes `?usuario=` off the URL: back when the drawer added it, else a replace. */
function closeDrawer() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("usuario")) return;
  if ((window.history.state as { pinboxDrawer?: boolean } | null)?.pinboxDrawer) {
    window.history.back();
    return;
  }
  params.delete("usuario");
  const search = params.toString();
  window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
}

/**
 * The details drawer (req. 28): a modal <dialog> on the right, so the browser traps focus,
 * closes it on Esc and gives focus back to "Detalhes". Its data comes from `openUser`,
 * which logs VIEW_USER before returning it (D152).
 */
export function UserDrawer({
  actions,
  now,
  staffName,
  canDelete,
  canEditFeatures,
  onDeleted,
  onFeaturesChanged,
}: {
  actions: UserActions;
  now: Date;
  staffName: string;
  canDelete: boolean;
  /** ADMIN only (D234): SUPPORT sees the switches read-only. */
  canEditFeatures: boolean;
  onDeleted: () => void;
  /** A switch was saved: the table's padlock follows without reloading the list. */
  onFeaturesChanged: (userId: string, features: Features) => void;
}) {
  const searchParams = useSearchParams();
  const userId = parseOpenUser({ usuario: searchParams.get("usuario") ?? undefined });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const requested = useRef<string | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const toast = useToast();

  useEffect(() => {
    if (!userId) {
      // `shown` below already hides an old account; the next opening asks again.
      requested.current = null;
      return;
    }
    // One call per opening, even when React runs this twice in development.
    if (requested.current === userId) return;
    requested.current = userId;
    actions.openUser(userId).then(
      (opened) => {
        if (requested.current !== userId) return;
        if (!opened) {
          toast.show({ message: copy.notFound });
          closeDrawer();
          return;
        }
        setLoaded({ id: userId, opened });
      },
      () => {
        if (requested.current !== userId) return;
        toast.show({ message: copy.failed });
        closeDrawer();
      },
    );
  }, [userId, toast, actions]);

  const shown = loaded && loaded.id === userId ? loaded.opened : null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (shown && !dialog.open) dialog.showModal();
    if (!shown && dialog.open) dialog.close();
  }, [shown]);

  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="drawer-title"
      // React passes a nested dialog's close up the tree: only this one's own counts.
      onClose={(event) => {
        if (event.target === event.currentTarget) closeDrawer();
      }}
      onClick={(event) => {
        if (event.target === ref.current) closeDrawer();
      }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-[520px] bg-white p-0 text-black backdrop:bg-[#191919]/60"
    >
      {shown && (
        <DrawerBody
          actions={actions}
          key={shown.details.id}
          details={shown.details}
          openedAt={shown.openedAt}
          now={now}
          staffName={staffName}
          canDelete={canDelete && !shown.details.isStaff}
          canEditFeatures={canEditFeatures}
          onFeaturesChanged={(features) => onFeaturesChanged(shown.details.id, features)}
          onDeleted={() => {
            requested.current = null;
            setLoaded(null);
            closeDrawer();
            onDeleted();
          }}
        />
      )}
    </dialog>
  );
}

function DrawerBody({
  actions,
  details: user,
  openedAt,
  now,
  staffName,
  canDelete,
  canEditFeatures,
  onDeleted,
  onFeaturesChanged,
}: {
  actions: UserActions;
  details: UserDetails;
  openedAt: Date;
  now: Date;
  staffName: string;
  canDelete: boolean;
  canEditFeatures: boolean;
  onDeleted: () => void;
  onFeaturesChanged: (features: Features) => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [resyncing, startResync] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const name = displayName(user);
  const dl = "m-0 grid grid-cols-[160px_minmax(0,1fr)] gap-x-4 gap-y-2 text-body-s";

  const resync = () =>
    startResync(async () => {
      const answer = await actions.resyncUser(user.id).catch(() => "failed" as const);
      toast.show({
        message:
          answer === "requested"
            ? copy.resyncDone(name)
            : answer === "not_connected"
              ? copy.resyncNotConnected
              : copy.failed,
      });
    });

  const usage: [string, string][] = [
    [copy.usageLabels.notes, formatCount(user.usage.notes)],
    [copy.usageLabels.rejected, formatCount(user.usage.rejected)],
    [copy.usageLabels.awaiting, formatCount(user.usage.awaiting)],
    [copy.usageLabels.saved, formatSavedTime(user.usage.savedMinutes)],
    [copy.usageLabels.activeDays, formatCount(user.usage.activeDays)],
    [copy.usageLabels.lastSeen, formatSeen(user.usage.lastSeenAt, now)],
  ];

  return (
    <div className="flex min-h-full flex-col gap-6 p-8">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="drawer-title" className="font-display text-[28px] leading-[1.3] font-bold">
            {name}
          </h2>
          <span className="text-body-s break-all">{user.email}</span>
        </div>
        <IconButton
          label={copy.close}
          icon={<CloseIcon />}
          variant="gray"
          onClick={closeDrawer}
          className="shrink-0"
        />
      </div>

      <p className="rounded-m bg-tertiary px-4 py-2 text-body-s">
        <strong>{copy.loggedLead}</strong>
        {copy.logged(staffName, formatTime(openedAt))}
      </p>

      <section aria-labelledby="drawer-account" className="flex flex-col gap-2">
        <h3 id="drawer-account" className="text-body-m font-bold">
          {copy.account}
        </h3>
        <dl className={dl}>
          <dt>ID</dt>
          <dd className="m-0 flex min-w-0 items-center gap-2">
            <span className="font-mono text-[13px] break-all">{user.id}</span>
            <button
              type="button"
              aria-label={copied ? copy.copied : copy.copyLabel}
              onClick={() =>
                navigator.clipboard
                  ?.writeText(user.id)
                  .then(() => setCopied(true))
                  .catch(() => undefined)
              }
              className="h-10 shrink-0 rounded-s bg-gray-400 px-3 text-body-xss font-bold hover:bg-gray-500"
            >
              {copied ? copy.copied : copy.copy}
            </button>
          </dd>
          <dt>{copy.columns.since}</dt>
          <dd className="m-0">{formatDate(user.createdAt)}</dd>
          <dt>{copy.plan}</dt>
          <dd className="m-0">{copy.planValue}</dd>
          <dt>{copy.timeZone}</dt>
          <dd className="m-0">{user.timeZone ?? NO_DATA}</dd>
        </dl>
      </section>

      <section aria-labelledby="drawer-connections" className="flex flex-col gap-2">
        <h3 id="drawer-connections" className="text-body-m font-bold">
          {copy.connections}
        </h3>
        <dl className={dl}>
          <dt>{copy.columns.gmail}</dt>
          <dd className="m-0">
            <GmailChip state={user.gmail.state} />
          </dd>
          <dt>{copy.lastSync}</dt>
          <dd className="m-0">{formatSyncedAt(user.gmail.lastSyncedAt, now)}</dd>
          <dt>{copy.lastError}</dt>
          <dd className="m-0 flex flex-col">
            <ErrorText error={user.gmail.error} />
            {user.ai.error && <ErrorText error={user.ai.error} />}
          </dd>
          <dt>{copy.ai}</dt>
          <dd className="m-0">
            {aiName(user.ai)} · <AiStateText state={user.ai.state} />
          </dd>
          <dt>{copy.model}</dt>
          <dd className="m-0">
            <span className="font-mono text-[13px]">{user.ai.model ?? NO_DATA}</span>
          </dd>
        </dl>
      </section>

      <FeaturesSection
        userId={user.id}
        initial={user.features}
        name={name}
        canEdit={canEditFeatures}
        setUserFeature={actions.setUserFeature}
        onChanged={onFeaturesChanged}
      />

      <section aria-labelledby="drawer-usage" className="flex flex-col gap-2">
        <h3 id="drawer-usage" className="text-body-m font-bold">
          {copy.usage}
        </h3>
        <dl className="m-0 grid grid-cols-3 gap-2">
          {usage.map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse gap-0.5 rounded-m bg-gray-300 p-3">
              <dt className="text-body-xss">{label}</dt>
              <dd className="m-0 font-display text-[22px] leading-[1.3] font-bold">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="text-body-xss">{copy.privacyNote}</p>
      {!canDelete && user.isStaff && <p className="text-body-xss">{copy.staffNote}</p>}

      <div className="mt-auto flex flex-wrap gap-3 border-t border-gray-600 pt-4">
        <Button variant="secondary" onClick={resync} disabled={resyncing}>
          {copy.resync}
        </Button>
        {canDelete && (
          <Button
            variant="secondary"
            aria-haspopup="dialog"
            onClick={() => setConfirming(true)}
            className="border-2 border-black bg-white hover:bg-gray-300"
          >
            {copy.delete}
          </Button>
        )}
      </div>

      {canDelete && (
        <DeleteDialog
          deleteUser={actions.deleteUser}
          open={confirming}
          user={user}
          name={name}
          onClose={() => setConfirming(false)}
          onDeleted={() => {
            setConfirming(false);
            toast.show({ message: copy.deleted(name) });
            onDeleted();
          }}
        />
      )}
    </div>
  );
}

/**
 * "Funcionalidades" (PRD 0010 req. 5–6): one switch per feature. A change shows at once and
 * goes back if the server says no. Only one change at a time.
 */
function FeaturesSection({
  userId,
  initial,
  name,
  canEdit,
  setUserFeature,
  onChanged,
}: {
  userId: string;
  initial: Features;
  name: string;
  canEdit: boolean;
  setUserFeature: UserActions["setUserFeature"];
  onChanged: (features: Features) => void;
}) {
  const toast = useToast();
  const [features, setFeatures] = useState(initial);
  const [saving, setSaving] = useState(false);

  const change = (feature: FeatureName, enabled: boolean) => {
    if (saving) return;
    const before = features;
    const next = { ...features, [FEATURE_KEY[feature]]: enabled };
    setFeatures(next);
    setSaving(true);
    setUserFeature(userId, feature, enabled)
      .catch(() => "failed" as const)
      .then((answer) => {
        setSaving(false);
        if (answer === "saved") {
          onChanged(next);
          toast.show({ message: copy.featureSaved(featureCopy[feature].label, enabled, name) });
          return;
        }
        setFeatures(before);
        toast.show({
          message: answer === "not_allowed" ? copy.featuresAdminOnly : copy.featureFailed,
        });
      });
  };

  return (
    <section aria-labelledby="drawer-features" className="flex flex-col gap-2">
      <h3 id="drawer-features" className="text-body-m font-bold">
        {copy.features}
      </h3>
      {!canEdit && <p className="text-body-s font-bold">{copy.featuresAdminOnly}</p>}
      <p className="text-body-s">{copy.featuresText}</p>
      <ul className="m-0 flex list-none flex-col rounded-m bg-gray-300 px-4">
        {FEATURES.map((feature) => (
          <FeatureRow
            key={feature}
            feature={feature}
            enabled={features[FEATURE_KEY[feature]]}
            readOnly={!canEdit}
            onChange={(enabled) => change(feature, enabled)}
          />
        ))}
      </ul>
    </section>
  );
}

function FeatureRow({
  feature,
  enabled,
  readOnly,
  onChange,
}: {
  feature: FeatureName;
  enabled: boolean;
  readOnly: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const id = useId();
  const { label, description } = featureCopy[feature];
  return (
    <li className="flex items-center gap-4 border-b border-gray-600 py-4 last:border-b-0">
      <div className="flex min-w-0 grow flex-col text-body-s">
        <span id={`${id}-label`} className="text-body-m font-bold">
          {label}
        </span>
        <span id={`${id}-text`}>{description}</span>
        <span id={`${id}-state`} className="font-bold">
          {enabled ? copy.featureOn : copy.featureOff}
        </span>
      </div>
      <Switch
        labelledBy={`${id}-label`}
        describedBy={`${id}-text ${id}-state`}
        checked={enabled}
        readOnly={readOnly}
        onCheckedChange={onChange}
      />
    </li>
  );
}

function ErrorText({ error }: { error: UserDetails["gmail"]["error"] }) {
  return (
    <span className="font-mono text-[13px]">
      {error ? formatErrorCode(error.code, error.at) : NO_DATA}
    </span>
  );
}

/** "Excluir conta…" (req. 31, D157): the email typed again, checked again on the server. */
function DeleteDialog({
  deleteUser,
  open,
  user,
  name,
  onClose,
  onDeleted,
}: {
  deleteUser: UserActions["deleteUser"];
  open: boolean;
  user: UserDetails;
  name: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startDelete] = useTransition();
  const toast = useToast();
  const fieldId = useId();
  const ready = emailMatches(typed, user.email) && !pending;

  // The browser focuses the first control (the close button); the field is what comes next.
  // Dialog's own effect has opened it by now: a child's effects run first.
  useEffect(() => {
    if (open) document.getElementById(fieldId)?.focus();
  }, [open, fieldId]);

  const confirm = () => {
    if (!ready) return;
    startDelete(async () => {
      const answer = await deleteUser(user.id, typed).catch(() => "failed" as const);
      if (answer === "deleted") onDeleted();
      else if (answer === "wrong_email") setError(copy.deleteWrongEmail);
      else toast.show({ message: copy.failed });
    });
  };

  return (
    <Dialog
      open={open}
      role="alertdialog"
      onClose={() => {
        setTyped("");
        setError(undefined);
        onClose();
      }}
      dismissOnBackdrop={false}
      title={copy.deleteTitle(name)}
      description={copy.deleteText}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button
            // aria-disabled, not disabled: it stays in the tab order (D116's pattern).
            aria-disabled={!ready || undefined}
            onClick={confirm}
            className="aria-disabled:cursor-not-allowed aria-disabled:bg-gray-500 aria-disabled:text-black"
          >
            {copy.deleteConfirm}
          </Button>
        </>
      }
    >
      <TextField
        id={fieldId}
        label={copy.deleteField}
        value={typed}
        error={error}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setTyped(event.target.value);
          setError(undefined);
        }}
      />
    </Dialog>
  );
}
