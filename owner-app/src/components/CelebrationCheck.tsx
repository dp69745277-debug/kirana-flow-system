import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2 } from 'lucide-react';

export function CelebrationCheck({
  show,
  title,
  subtitle,
}: {
  show: boolean;
  title: string;
  subtitle?: string;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: -6 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/60 p-4 flex items-center gap-3 shadow-lg shadow-emerald-500/10"
        >
          <motion.div
            initial={{ rotate: -45, scale: 0.4 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 18, delay: 0.05 }}
            className="h-11 w-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0"
          >
            <CheckCircle2 size={24} />
          </motion.div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">{title}</div>
            {subtitle && (
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300 mt-0.5">
                {subtitle}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
