export function RetroWindowHeader({
  title,
  rightSlot
}: {
  title: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="retro-stripe-bar">
      <span className="retro-rivet" aria-hidden />
      <span className="retro-stripe-plate pixel">{title}</span>
      <span className="flex-1" />
      {rightSlot && <div className="border border-ink bg-tile px-2 py-0.5">{rightSlot}</div>}
    </div>
  );
}

export default RetroWindowHeader;
