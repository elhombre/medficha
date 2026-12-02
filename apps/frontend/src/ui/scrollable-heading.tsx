import { Title } from '@mantine/core'
import { useEffect, useRef } from 'react'

export function ScrollableHeading({ text }: { text: string }) {
  const scrollerRef = useRef<HTMLHeadingElement>(null)
  const startRef = useRef<HTMLSpanElement>(null)
  const endRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    scroller.scrollLeft = 0

    if (typeof CSS !== 'undefined' && CSS.supports('animation-timeline', 'scroll()')) {
      return
    }

    const start = startRef.current
    const end = endRef.current
    if (!start || !end) return

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.target === start) scroller.classList.toggle('more-start', !entry.isIntersecting)
          if (entry.target === end) scroller.classList.toggle('more-end', !entry.isIntersecting)
        }
      },
      { root: scroller, threshold: 0, rootMargin: '1px' },
    )
    observer.observe(start)
    observer.observe(end)
    return () => {
      observer.disconnect()
      scroller.classList.remove('more-start', 'more-end')
    }
  }, [text])

  return (
    <Title order={1} size="h4" ref={scrollerRef} className="workspace-scrollable-heading" title={text}>
      <span className="workspace-scrollable-track">
        <span ref={startRef} className="workspace-scroll-sentinel" aria-hidden="true" />
        <span>{text}</span>
        <span ref={endRef} className="workspace-scroll-sentinel" aria-hidden="true" />
      </span>
    </Title>
  )
}
