interface MappingVerifyCardProps {
  title: string
  imageBase64: string
  coordsLabel: string
  onRemap: () => void
}

export default function MappingVerifyCard({
  title,
  imageBase64,
  coordsLabel,
  onRemap
}: MappingVerifyCardProps): React.JSX.Element {
  return (
    <div className="verify-card">
      <h4>{title}</h4>
      <img src={`data:image/png;base64,${imageBase64}`} alt={title} />
      <div className="coords">{coordsLabel}</div>
      <button onClick={onRemap}>Remap</button>
    </div>
  )
}
