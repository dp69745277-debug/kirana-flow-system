import { Store, ShoppingCart, Package, BookOpen } from 'lucide-react';
import { motion } from 'motion/react';
import { useCart } from '@/context/CartContext';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { cn } from './ui';

interface BottomNavProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  activeOrderCount: number;
}

export function BottomNav({ activeTab, onSelectTab, activeOrderCount }: BottomNavProps) {
  const { isModuleEnabled } = useCustomerAuth();
  const { t } = useLanguage();
  const { totalItemsCount } = useCart();

  const navItems = [
    ...(isModuleEnabled('customer_catalog')
      ? [
          { id: 'shop', label: t('nav.catalog'), icon: Store, badge: 0 },
          { id: 'cart', label: t('nav.cart'), icon: ShoppingCart, badge: totalItemsCount, badgeColor: 'bg-red-600 text-white' },
        ]
      : []),
    {
      id: 'orders',
      label: t('nav.orders'),
      icon: Package,
      badge: activeOrderCount,
      badgeColor: 'bg-brand text-white animate-pulse',
    },
    ...(isModuleEnabled('khata') ? [{ id: 'khata', label: t('nav.khata'), icon: BookOpen, badge: 0 }] : []),
  ].slice(0, 4);

  return (
    <>
      {/* Mobile Fixed Bottom Navigation Bar (max 4 tabs, Capacitor safe-bottom) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 safe-bottom flex items-center justify-around shadow-lg">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={cn(
                'relative flex-1 min-h-[50px] flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-all cursor-pointer active:scale-95',
                isActive ? 'text-brand font-bold' : 'text-slate-500 hover:text-slate-700 font-medium'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="custBottomNavPill"
                  transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  className="absolute inset-x-1.5 inset-y-0.5 rounded-xl bg-teal-50 dark:bg-teal-950/50 -z-10"
                />
              )}
              <div className="relative">
                <Icon size={20} strokeWidth={isActive ? 2.4 : 1.8} />
                {item.badge > 0 && (
                  <span
                    className={cn(
                      'absolute -top-1.5 -right-2.5 px-1.5 min-w-[18px] h-[18px] rounded-full text-[10px] font-bold flex items-center justify-center shadow-xs',
                      item.badgeColor || 'bg-red-600 text-white'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] mt-1 tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Desktop Left Sidebar Navigation */}
      <aside className="hidden md:flex flex-col w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 min-h-[calc(100vh-64px)] p-4">
        <div className="space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={cn(
                  'w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold transition-all cursor-pointer',
                  isActive
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                )}
              >
                <div className="flex items-center gap-3">
                  <Icon size={19} className={isActive ? 'text-emerald-600' : 'text-slate-500'} />
                  <span>{item.label}</span>
                </div>
                {item.badge > 0 && (
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-xs font-bold',
                      item.badgeColor || 'bg-red-600 text-white'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>
    </>
  );
}
