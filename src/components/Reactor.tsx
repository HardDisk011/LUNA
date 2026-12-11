import { useEffect, useRef } from 'react'

interface ReactorProps {
  active?: boolean
}

export function Reactor({ active = true }: ReactorProps) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return

    let frame = 0
    let animation = 0
    const particles = Array.from({ length: 26 }, (_, index) => ({
      angle: (index / 26) * Math.PI * 2,
      radius: 30 + (index % 5) * 12,
      speed: 0.0015 + (index % 4) * 0.0006,
      size: 1 + (index % 3) * 0.6,
    }))

    const draw = () => {
      frame += 1
      const width = canvas.width
      const height = canvas.height
      const centerX = width / 2
      const centerY = height / 2
      context.clearRect(0, 0, width, height)

      context.save()
      context.translate(centerX, centerY)

      for (let ring = 0; ring < 4; ring += 1) {
        context.beginPath()
        context.strokeStyle = `rgba(140, 246, 255, ${0.22 - ring * 0.04})`
        context.lineWidth = 1
        context.setLineDash(ring % 2 ? [4, 12] : [])
        context.arc(0, 0, 52 + ring * 26, frame * 0.003 * (ring % 2 ? -1 : 1), frame * 0.003 + Math.PI * 2)
        context.stroke()
      }

      context.setLineDash([])
      for (const particle of particles) {
        particle.angle += particle.speed * (active ? 1 : 0.25)
        const x = Math.cos(particle.angle) * particle.radius
        const y = Math.sin(particle.angle) * particle.radius * 0.62
        context.beginPath()
        context.fillStyle = `rgba(140, 246, 255, ${0.3 + particle.size * 0.14})`
        context.arc(x, y, particle.size, 0, Math.PI * 2)
        context.fill()
      }

      const pulse = 1 + Math.sin(frame * 0.05) * 0.08
      context.beginPath()
      context.fillStyle = 'rgba(140, 246, 255, 0.12)'
      context.arc(0, 0, 20 * pulse, 0, Math.PI * 2)
      context.fill()
      context.beginPath()
      context.fillStyle = 'rgba(214, 253, 255, 0.85)'
      context.arc(0, 0, 5, 0, Math.PI * 2)
      context.fill()
      context.restore()

      animation = requestAnimationFrame(draw)
    }

    draw()
    return () => cancelAnimationFrame(animation)
  }, [active])

  return <canvas ref={ref} width={420} height={260} className="reactor-canvas" aria-hidden="true" />
}
