import React, { useMemo, useState } from 'react';
import { Store, Search, RefreshCw } from 'lucide-react';
import { usePartnerAuth } from '@/context/PartnerAuthContext';
import { formatCurrency, formatDate } from '@/lib/format';
import { Badge, Button, Card, Input } from '@/components/ui';
import type { ReferredStoreRow, StoreType } from '@/lib/types';

type FilterKind = 'all' | 'paid' | 'trial' | 'inactive';

const STORE_TYPE_LABEL: Record<StoreType, string> = {
  retail: 'Retail',
  wholesale: 'Wholesale',
  hybrid: 'Hybrid',
  mandi: 'Mandi / APMC',
};

function getPlanBadge(row: ReferredStoreRow) {
  if (!row.is_active || row.subscription_status === 'suspended') {
    return <Badge variant="rose" size="sm">Paused</Badge>;
  }
  if (row.subscription_status === 'active') {
    return <Badge variant="emerald" size="sm">Paid Active</Badge>;
  }
  if (row.subscription_status === 'trial') {
    return <Badge variant="teal" size="sm">Trial</Badge>;
  }
  return <Badge variant="amber" size="sm">Expired</Badge>;
}

export const ReferralsScreen: React.FC = () => {
  const { referredStores, dataLoading, refreshData } = usePartnerAuth();
  const [filter, setFilter] = useState<FilterKind>('all');
  const [search, setSearch] = useState('');

  const counts = useMemo(() => {
    let paid = 0;
    let trial = 0;
    let inactive = 0;
    for (const s of referredStores) {
      if (!s.is_active || s.subscription_status === 'suspended' || s.subscription_status === 'expired') {
        inactive += 1;
      } else if (s.subscription_status === 'active') {
        paid += 1;
      } else {
        trial += 1;
      }
    }
    return { all: referredStores.length, paid, trial, inactive };
  }, [referredStores]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return referredStores.filter((row) => {
      if (filter === 'paid' && !(row.subscription_status === 'active' && row.is_active)) return false;
      if (filter === 'trial' && !(row.subscription_status === 'trial' && row.is_active)) return false;
      if (
        filter === 'inactive' &&
        row.is_active &&
        row.subscription_status !== 'expired' &&
        row.subscription_status !== 'suspended'
      ) {
        return false;
      }
      if (q && !row.shop_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [referredStores, filter, search]);

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            My Referred Stores
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track merchants who joined with your referral code, their plan stage, and commissions earned.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          loading={dataLoading}
          onClick={() => void refreshData()}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Refresh
        </Button>
      </div>

      {/* Filters + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'paid', label: `Paid Active (${counts.paid})` },
              { id: 'trial', label: `Trial (${counts.trial})` },
              { id: 'inactive', label: `Expired / Paused (${counts.inactive})` },
            ] as Array<{ id: FilterKind; label: string }>
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                filter === chip.id
                  ? 'bg-brand text-white border-transparent'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="text"
            placeholder="Search shop name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 min-h-[38px]"
          />
        </div>
      </div>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Store className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
              {referredStores.length === 0
                ? 'No stores referred yet'
                : 'No referred stores match this filter'}
            </p>
            <p className="text-xs text-slate-400">
              {referredStores.length === 0
                ? 'Share your referral link from the Overview tab to onboard Kirana and Mandi stores.'
                : 'Try clearing the search box or switching filter tabs.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                  <th className="px-5 py-3">Shop Name</th>
                  <th className="px-5 py-3">Store Type</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Joined</th>
                  <th className="px-5 py-3 text-right">Commission Earned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3.5 font-bold text-slate-900 dark:text-white">
                      {s.shop_name}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant="indigo" size="sm">
                        {STORE_TYPE_LABEL[s.store_type] || s.store_type}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5">{getPlanBadge(s)}</td>
                    <td className="px-5 py-3.5 text-slate-500 dark:text-slate-400">
                      {formatDate(s.created_at)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(s.commission_earned)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
