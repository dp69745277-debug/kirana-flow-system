import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Badge, Button, Card, Input, Label, useToast } from '@/components/ui';

type KeyStatus = { configured: boolean; key_hint: string | null };

export function GeminiApiKeyCard({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [status, setStatus] = useState<KeyStatus>({ configured: false, key_hint: null });
  const [key, setKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let active = true;
    void supabase.rpc('admin_get_gemini_key_status').then(({ data, error }) => {
      if (!active) return;
      if (error) toastRef.current(error.message, 'error');
      else setStatus(data as KeyStatus);
      setLoading(false);
    });
    return () => { active = false; };
  }, [isSuperAdmin]);

  async function saveKey(clear = false) {
    if (!isSuperAdmin) return;
    if (!clear && key.trim().length < 20) return toastRef.current('Enter a valid Gemini API key.', 'error');
    setSaving(true);
    const { data, error } = await supabase.rpc('admin_save_gemini_api_key', { p_api_key: clear ? null : key.trim(), p_clear: clear });
    setSaving(false);
    if (error) return toastRef.current(error.message, 'error');
    setStatus(data as KeyStatus);
    setKey('');
    toastRef.current(clear ? 'Gemini API key removed.' : 'Gemini API key saved securely.', 'success');
  }

  if (!isSuperAdmin) return null;
  return (
    <Card className="space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-violet-50 p-2.5 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300"><KeyRound size={18} /></div>
          <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">Kiku AI (Gemini API)</h2><p className="mt-1 text-[11px] text-slate-500">Powers Kiku voice commands, business help, and purchase bill scans. The full key is write-only and never returned to the browser.</p></div>
        </div>
        <Badge variant={status.configured ? 'emerald' : 'amber'} size="xs">{loading ? 'Checking…' : status.configured ? `Configured · ••••${status.key_hint ?? ''}` : 'Not configured'}</Badge>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Label>Gemini API key</Label>
          <div className="relative">
            <Input
              type={showKey ? 'text' : 'password'}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder={status.configured ? 'Saved key · enter a new key to replace' : 'Paste Gemini API key'}
              autoComplete="new-password"
              disabled={!isSuperAdmin || loading}
              className="pr-11"
            />
            <button type="button" onClick={() => setShowKey((value) => !value)} aria-label={showKey ? 'Hide API key' : 'Show API key'} className="absolute right-3 top-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
              {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>
        <Button onClick={() => void saveKey()} disabled={!key.trim() || loading} loading={saving} icon={<Save size={14} />}>Save key</Button>
        {status.configured && <Button variant="outline" onClick={() => void saveKey(true)} disabled={loading} loading={saving} icon={<Trash2 size={14} />}>Remove key</Button>}
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-slate-500"><ShieldCheck size={13} className="text-emerald-600" /> Saved by a Super Admin only. Edge Functions read the key server-side; no app reads it into a browser.</p>
    </Card>
  );
}
