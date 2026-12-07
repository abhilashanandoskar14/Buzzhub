import { useEffect, type CSSProperties } from 'react'

type LaunchScreenProps = {
  onComplete: () => void
}

const hiveRows = [
  { y: -117, xPositions: [-46, 0, 46] },
  { y: -78, xPositions: [-92, -46, 0, 46, 92] },
  { y: -39, xPositions: [-115, -69, -23, 23, 69, 115] },
  { y: 0, xPositions: [-138, -92, -46, 0, 46, 92, 138] },
  { y: 39, xPositions: [-115, -69, -23, 23, 69, 115] },
  { y: 78, xPositions: [-92, -46, 0, 46, 92] },
  { y: 117, xPositions: [-46, 0, 46] },
]

const hexagons = hiveRows
  .flatMap((row) =>
    row.xPositions.map((x) => ({
      x,
      y: row.y,
      core: x === 0 && row.y === 0,
      distance: Math.hypot(x, row.y),
    })),
  )
  .sort((first, second) => first.distance - second.distance)
  .map((hexagon, index) => ({
    ...hexagon,
    delay: hexagon.core ? 0.2 : 0.5 + index * 0.07,
  }))

function LaunchScreen({ onComplete }: LaunchScreenProps) {
  useEffect(() => {
    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches

    const timer = window.setTimeout(
      onComplete,
      reducedMotion ? 700 : 5000,
    )

    return () => window.clearTimeout(timer)
  }, [onComplete])

  return (
    <div
      className="launch-screen"
      role="status"
      aria-label="BuzzHub is loading"
      aria-live="polite"
    >
      <div className="launch-glow" aria-hidden="true" />

      <div className="honeycomb" aria-hidden="true">
        <span className="hive-hanger" />

        {hexagons.map((hexagon, index) => (
          <span
            key={`${hexagon.x}-${hexagon.y}-${index}`}
            className={`launch-hex ${hexagon.core ? 'is-core' : ''}`}
            style={
              {
                '--hex-x': `${hexagon.x}px`,
                '--hex-y': `${hexagon.y}px`,
                '--hex-delay': `${hexagon.delay}s`,
              } as CSSProperties
            }
          />
        ))}

        <div className="queen-bee">
          <img
            src="/images/queen-bee.webp"
            alt=""
            width="768"
            height="512"
          />
        </div>
      </div>

      <div className="launch-brand">
        <span>Buzz</span>
        <strong>Hub</strong>
      </div>

      <div className="launch-sponsor">
        <span>created for</span>
        <strong>FORBES MARKETPLACE</strong>
      </div>

      <div className="launch-progress" aria-hidden="true">
        <span />
      </div>

      <p className="launch-message">Preparing your research workspace</p>
    </div>
  )
}

export default LaunchScreen