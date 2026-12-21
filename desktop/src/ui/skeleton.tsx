export function SettingsSkeleton({ rows = 2 }: { rows?: number }) {
  return <div role="status" className="settings-skeleton">
    <span className="sr-only">Loading settings</span>
    {Array.from({ length: rows }, (_, index) => <div key={index} aria-hidden="true" className="field settings-row">
      <span><i /><i /></span><i />
    </div>)}
  </div>;
}
