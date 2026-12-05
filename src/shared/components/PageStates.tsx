import React from "react";
import { AlertTriangle, CheckCircle2, Inbox, Loader2, Lock, RefreshCw } from "lucide-react";
import { Button, Card, CardContent } from "./ui";

export function LoadingState({ message = "Loading institutional data..." }: { message?: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center py-12 text-slate-500">
        <Loader2 className="h-7 w-7 animate-spin text-blue-700" />
        <p className="mt-3 text-sm font-medium">{message}</p>
      </CardContent>
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center py-12 text-center">
        <div className="rounded-full bg-slate-100 p-3 text-slate-500 dark:bg-slate-800">
          <Inbox className="h-6 w-6" />
        </div>
        <h4 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h4>
        <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">{description}</p>
        {action && <div className="mt-4">{action}</div>}
      </CardContent>
    </Card>
  );
}

export function ErrorState({
  title = "Operation Failed",
  error,
  onRetry,
}: {
  title?: string;
  error: string;
  onRetry?: () => void;
}) {
  return (
    <Card role="alert" className="border-red-200 bg-red-50/50 dark:border-red-900 dark:bg-red-950/30">
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <h4 className="text-sm font-semibold text-red-900 dark:text-red-200">{title}</h4>
            <p className="mt-1 text-xs text-red-700 dark:text-red-300">{error}</p>
          </div>
        </div>
        {onRetry && (
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function SuccessBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
    >
      <div className="flex items-center gap-2">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100 dark:text-emerald-100 dark:hover:bg-emerald-900/60"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function PermissionDeniedState({
  requiredPermission,
  moduleName,
}: {
  requiredPermission?: string;
  moduleName?: string;
}) {
  return (
    <Card className="border-amber-200 dark:border-amber-900">
      <CardContent className="flex flex-col items-center justify-center py-12 text-center">
        <div className="rounded-full bg-amber-50 p-3 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
          <Lock className="h-6 w-6" />
        </div>
        <h4 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
          Access Restricted
        </h4>
        <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-400">
          You do not have authorization{moduleName ? ` to access ${moduleName}` : ""}.
          {requiredPermission ? ` Required permission or entitlement: ${requiredPermission}.` : ""}
        </p>
      </CardContent>
    </Card>
  );
}
