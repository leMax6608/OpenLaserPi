import { useLang } from '../../locales'
import { axes, type Frame } from './selection'

interface Props {
  frame: Frame
  pixel: number
  single: boolean
  locked: boolean
}

export function Handles({ frame, pixel, single, locked }: Props) {
  const { t } = useLang()
  const w = frame.width / pixel,
    h = frame.height / pixel
  const transform =
    'translate(' + frame.center.join(' ') + ') rotate(' + frame.angle + ') scale(' + pixel + ')'
  const top = h / 2
  return (
    <g
      transform={transform}
      className="design-handles"
      fill="var(--surface)"
      stroke="var(--accent-strong)"
      strokeWidth="1.5"
    >
      <g pointerEvents="none" fill="none">
        <rect
          x={-w / 2}
          y={-h / 2}
          width={w}
          height={h}
          strokeWidth="1"
          strokeDasharray={single ? undefined : '6 3'}
        />
        <path d={'M0 ' + top + 'V' + (Math.max(top, 13) + 29)} strokeWidth="1" />
      </g>
      {(Object.keys(axes) as (keyof typeof axes)[]).map((name) => {
        const [x, y] = axes[name]
        const corner = x !== 0 && y !== 0
        if (!corner && (!single || locked || (x ? w < 30 || h < 58 : h < 30 || w < 58))) return null
        if ((w < 26 && x < 0) || (h < 26 && y < 0)) return null
        const angle = Math.atan2(y, x) + (frame.angle * Math.PI) / 180
        const cursor =
          ['ew', 'nesw', 'ns', 'nwse'][((Math.round((angle * 4) / Math.PI) % 4) + 4) % 4] +
          '-resize'
        return (
          <g
            key={name}
            data-grip={name}
            style={{ cursor }}
            transform={'translate(' + x * Math.max(w / 2, 13) + ' ' + y * Math.max(h / 2, 13) + ')'}
          >
            <title>{t(corner ? 'studioScale' : x ? 'studioWidth' : 'studioHeight')}</title>
            <circle r="12" fill="transparent" stroke="none" />
            <rect x="-4" y="-4" width="8" height="8" rx="1" pointerEvents="none" />
          </g>
        )
      })}
      <g
        data-grip="rotate"
        cursor="grab"
        transform={'translate(0 ' + (Math.max(top, 13) + 33) + ')'}
      >
        <title>{t('studioTurn')}</title>
        <circle r="13" fill="transparent" stroke="none" />
        <circle r="9" pointerEvents="none" />
        <path
          pointerEvents="none"
          d="M4 -2A4.5 4.5 0 1 0 4 2 M4 5V2H1"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </g>
    </g>
  )
}
