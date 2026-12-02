import { Title } from '@mantine/core'
import { useLayoutEffect, useRef, useState } from 'react'

export function ScrollableHeading({ text }: { text: string }) {
  const scrollerRef = useRef<HTMLHeadingElement>(null)
  const trackRef = useRef<HTMLSpanElement>(null)
  const [hidden, setHidden] = useState({ left: false, right: false })

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const track = trackRef.current
    if (!scroller || !track) return

    const measure = () => {
      const viewport = scroller.getBoundingClientRect()
      const content = track.getBoundingClientRect()
      const left = content.left < viewport.left - 0.5
      const right = content.right > viewport.right + 0.5
      setHidden(current => (current.left === left && current.right === right ? current : { left, right }))
    }

    scroller.scrollLeft = 0
    measure()
    scroller.addEventListener('scroll', measure, { passive: true })
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    observer.observe(track)
    return () => {
      scroller.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [text])

  return (
    <Title
      order={1}
      size="h4"
      ref={scrollerRef}
      className="workspace-scrollable-heading"
      title={text}
      tabIndex={hidden.left || hidden.right ? 0 : undefined}
      data-hidden-left={hidden.left || undefined}
      data-hidden-right={hidden.right || undefined}
    >
      <span ref={trackRef} className="workspace-scrollable-track">
        {text}
      </span>
    </Title>
  )
}
