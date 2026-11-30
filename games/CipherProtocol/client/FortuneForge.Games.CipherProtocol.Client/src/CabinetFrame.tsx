const bevel = (x: number, y: number, width: number, height: number, cut: number) =>
  `M${x + cut} ${y}H${x + width - cut}L${x + width} ${y + cut}V${y + height - cut}L${x + width - cut} ${y + height}H${x + cut}L${x} ${y + height - cut}V${y + cut}Z`

/** Inked metal rails over the live reels; the opening never covers game content. */
export function CabinetFrame({ bays = false }: { bays?: boolean }) {
  const height = bays ? 174 : 640
  const inset = bays ? 20 : 41
  const opening = bevel(inset, inset, 1000 - inset * 2, height - inset * 2, 8)
  return <svg className={`cp-cabinet-frame${bays ? ' cp-cabinet-frame--bays' : ''}`} viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path d={`${bevel(2, 2, 996, height - 4, 25)} ${opening}`} fill="#060e13" fillRule="evenodd" />
    <path d={`${bevel(9, 8, 982, height - 16, 20)} ${opening}`} fill="#344a52" fillRule="evenodd" stroke="#02090e" strokeWidth="3" />
    <path d={`M29 9H971L990 28 M10 ${height - 30}V29L29 9`} fill="none" stroke="#aac1c2" strokeWidth="5" />
    <path d={`M990 29V${height - 29}L971 ${height - 10}H29L10 ${height - 29}`} fill="none" stroke="#121f28" strokeWidth="7" />
    {!bays && <>
      <path d={`M21 56V${height - 33}L35 ${height - 19}H300 M700 ${height - 19}H964L979 ${height - 34}V${height - 90}`} fill="none" stroke="#e8a83d" strokeWidth="7" />
      <path d={`M24 57V${height - 36}L37 ${height - 23}H300 M701 ${height - 23}H961`} fill="none" stroke="#ffe29b" strokeWidth="2" />
      <path d={`${bevel(29, 28, 942, height - 56, 12)} ${opening}`} fill="#0a1820" fillRule="evenodd" stroke="#789697" strokeWidth="2" />
      <path d={opening} fill="none" stroke="#568b8d" strokeWidth="2" />
      <path d="M54 34H350 M650 34H945" stroke="#8be2df" strokeWidth="3" />
      <path d={`M48 ${height - 33}H258 M742 ${height - 33}H952`} stroke="#506f75" strokeWidth="3" />
      <path d="M16 31L32 15H124L113 25H38L25 39Z" fill="#f7c65e" stroke="#121b20" strokeWidth="2" />
      <path d={`M984 ${height - 31}L969 ${height - 15}H879L890 ${height - 25}H963L975 ${height - 39}Z`} fill="#e7ae48" stroke="#121b20" strokeWidth="2" />
    </>}
    {(bays ? [[36, 14], [964, 14], [36, height - 14], [964, height - 14]] : [[160, 17], [840, 17], [160, height - 17], [840, height - 17]]).map(([x, y]) =>
      <g key={`${x}:${y}`}><circle cx={x} cy={y} r="4" fill="#071219" stroke="#8ea8a9" strokeWidth="1.5" /><path d={`M${x - 1.5} ${y + 1.5}L${x + 1.5} ${y - 1.5}`} stroke="#839c9e" strokeWidth="1.5" /></g>)}
  </svg>
}
