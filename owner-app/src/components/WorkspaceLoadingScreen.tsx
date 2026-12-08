import { LoaderCircle, Store } from 'lucide-react';

export default function WorkspaceLoadingScreen({
  appName,
  logoUrl,
  primaryColor,
}: {
  appName: string;
  logoUrl?: string | null;
  primaryColor?: string;
}) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-2 bg-[#F7F8FA] px-5 text-slate-900 dark:bg-[#090d16] dark:text-slate-100">
      <div className="relative mb-4 grid h-20 w-20 place-items-center">
        <span className="absolute inset-1 rounded-[26px] bg-emerald-500/10 animate-pulse" />
        <div className="absolute inset-0 rounded-[28px] border-2 border-slate-200 border-t-emerald-600 animate-spin dark:border-slate-800 dark:border-t-emerald-400" />
        {logoUrl ? (
          <img src={logoUrl} alt={appName} className="relative h-14 w-14 rounded-2xl object-cover shadow-sm animate-pulse" />
        ) : (
          <div className="relative grid h-14 w-14 place-items-center rounded-2xl text-white shadow-sm" style={{ backgroundColor: primaryColor || '#0F766E' }}>
            <Store size={25} />
          </div>
        )}
        <span className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border-2 border-[#F7F8FA] bg-white text-emerald-700 shadow-sm dark:border-[#090d16] dark:bg-slate-900 dark:text-emerald-300">
          <LoaderCircle size={16} className="animate-spin" />
        </span>
      </div>
      <p className="text-sm font-bold tracking-tight">Loading workspace...</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">{appName}</p>
    </div>
  );
}
