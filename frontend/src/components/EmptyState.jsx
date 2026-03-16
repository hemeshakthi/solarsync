/**
 * EmptyState
 *
 * Props:
 *   icon     – ReactNode
 *   title    – string
 *   message  – string
 *   action   – ReactNode (optional button / link)
 */
export default function EmptyState({ icon, title, message, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
      {icon && (
        <div className="p-4 rounded-2xl bg-gray-800/50 border border-gray-700/40 text-gray-500">
          {icon}
        </div>
      )}
      <div>
        <p className="text-gray-400 font-medium text-sm">{title}</p>
        {message && <p className="text-gray-600 text-xs mt-1">{message}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
