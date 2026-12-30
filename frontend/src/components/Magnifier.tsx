import { useEffect, useLayoutEffect, useRef } from 'react'

const ZOOM = 1.5
const HANDLE = 44

/**
 * A lens over the contract. It holds a second copy of the real text, enlarged,
 * and moves that copy the opposite way, so the text under the lens lines up.
 * Decoration only: it knows nothing about the results.
 */
export function Magnifier({ text }: { text: string }) {
  const layer = useRef<HTMLDivElement>(null)
  const lens = useRef<HTMLDivElement>(null)
  const copy = useRef<HTMLDivElement>(null)

  // A layout effect, so the last frame is cancelled before the lens leaves the page.
  useLayoutEffect(() => {
    const paper = layer.current!.parentElement!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let mouse: { x: number; y: number } | null = null
    let at: { x: number; y: number } | null = null

    const place = (now: number) => {
      const box = paper.getBoundingClientRect()
      const radius = lens.current!.offsetWidth / 2
      // Glide only over the part of the contract that is on the screen.
      const top = Math.max(0, -box.top) + radius
      const bottom = Math.min(box.height, window.innerHeight - box.top) - radius - HANDLE
      const left = radius
      const right = box.width - radius - HANDLE
      const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(Math.max(low, high), value))

      const time = now / 1000
      const path = still.matches
        ? { x: right, y: top }
        : {
            x: left + ((right - left) * (1 - Math.cos(time * 0.9))) / 2,
            y: top + (Math.max(0, bottom - top) * (1 - Math.cos(time * 0.17))) / 2,
          }
      const goal =
        mouse && !still.matches ? { x: mouse.x - box.left, y: mouse.y - box.top } : path
      const speed = mouse ? 0.3 : 0.06
      at = at && !still.matches ? { x: at.x + (goal.x - at.x) * speed, y: at.y + (goal.y - at.y) * speed } : goal

      const x = clamp(at.x, left, right)
      const y = clamp(at.y, radius, box.height - radius - HANDLE)
      lens.current!.style.transform = `translate3d(${x - radius}px, ${y - radius}px, 0)`
      copy.current!.style.transform = `translate3d(${radius - x * ZOOM}px, ${radius - y * ZOOM}px, 0) scale(${ZOOM})`
    }

    const run = (now: number) => {
      place(now)
      frame = requestAnimationFrame(run)
    }
    const begin = () => {
      cancelAnimationFrame(frame)
      if (still.matches) place(0)
      else frame = requestAnimationFrame(run)
    }
    const follow = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') mouse = { x: e.clientX, y: e.clientY }
    }
    const letGo = () => {
      mouse = null
    }

    begin()
    still.addEventListener('change', begin)
    paper.addEventListener('pointermove', follow)
    paper.addEventListener('pointerleave', letGo)
    return () => {
      cancelAnimationFrame(frame)
      still.removeEventListener('change', begin)
      paper.removeEventListener('pointermove', follow)
      paper.removeEventListener('pointerleave', letGo)
    }
  }, [text])

  return (
    <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 select-none" data-lens>
      <div ref={lens} className="absolute top-0 left-0 size-32 will-change-transform wide:size-44">
        <div className="absolute top-[85.4%] left-[85.4%] h-2.5 w-14 origin-[0_50%] -translate-y-1/2 rotate-45 rounded bg-ink" />
        <div className="absolute inset-0 overflow-hidden rounded-full border-3 border-ink bg-sheet">
          {/* The rim is 3px wide, so the copy starts 3px up and left to stay in line. */}
          <div className="absolute -top-[3px] -left-[3px]">
            <LensCopy ref={copy} text={text} />
          </div>
        </div>
      </div>
    </div>
  )
}

/** Laid out exactly like the contract below it, so its width is set from the paper. */
function LensCopy({ text, ref }: { text: string; ref: React.RefObject<HTMLDivElement | null> }) {
  useEffect(() => {
    const node = ref.current!
    const paper = node.closest('[data-lens]')!.parentElement!
    const fit = new ResizeObserver(() => {
      node.style.width = `${paper.clientWidth}px`
    })
    fit.observe(paper)
    return () => fit.disconnect()
  }, [ref])

  return (
    <div ref={ref} className="paper-text absolute top-0 left-0 origin-top-left will-change-transform">
      <div className="contract">{text}</div>
    </div>
  )
}
