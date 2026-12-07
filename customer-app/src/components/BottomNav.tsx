import { Store, ShoppingCart, Package, BookOpen, User } from 'lucide-react';
import { motion } from 'motion/react';
import { useCart } from '@/context/CartContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { cn } from './ui';

interface BottomNavProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  activeOrderCount: number;
}

export function BottomNav({ activeTab, onSelectTab, activeOrderCount }: BottomNavProps) {
  const { t } = useLanguage();
  const { brand } = useBrand();
  const { totalItemsCount } = useCart();

  const custDefaults = brand.default_modules?.customer_app;
  const navItems = [
    ...(custDefaults?.customer_catalog === false
      ? []
      : [
          { id: 'shop', label: t('nav.catalog'), icon: Store, badge: 0 },
          { id: 'cart', label: t('nav.cart'), icon: ShoppingCart, badge: totalItemsCount, badgeColor: 'bg-red-600 text-white' },
        ]),
    {
      id: 'orders',
      label: t('nav.orders'),
      icon: Package,
      badge: activeOrderCount,
      badgeColor: 'bg-brand text-white',
    },
    ...(custDefaults?.khata === false ? [] : [{ id: 'khata', label: t('nav.khata'), icon: BookOpen, badge: 0 }]),
    { id: 'profile', label: t('nav.accountProfile'), icon: User, badge: 0 },
  ];

  return (
    <>
      {/* Mobile Fixed Bottom Navigation Bar (all 5 core tabs compact & touch-friendly) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-1 py-1.5 safe-bottom flex items-center justify-around shadow-lg">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={cn(
                'relative flex-1 min-w-0 min-h-[50px] flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-all cursor-pointer active:scale-95',
                isActive ? 'text-brand font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-medium'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="custBottomNavPill"
                  transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  className="absolute inset-x-1 inset-y-0.5 rounded-xl bg-teal-50 dark:bg-teal-950/50 -z-10"
                />
              )}
              <div className="relative">
                <Icon size={19} strokeWidth={isActive ? 2.4 : 1.8} />
                {item.badge > 0 && (
                  <span
                    className={cn(
                      'absolute -top-1.5 -right-2.5 px-1 min-w-[16px] h-[16px] rounded-full text-[10px] font-bold flex items-center justify-center shadow-xs',
                      item.badgeColor || 'bg-red-600 text-white'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] mt-1 tracking-tight truncate max-w-full px-0.5">{item.label}</span>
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
                  'relative w-full flex items-center justify-between px-4 py-3 text-sm font-semibold transition-all duration-150 cursor-pointer hover-lift',
                  isActive
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'text-slate-600 dark:text-slate-300 border border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                )}
              >
                <div className="flex items-center gap-3">
                  <Icon size={19} className={isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'} />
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
