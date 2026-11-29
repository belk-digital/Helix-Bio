'use client'

import React, { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import Image from 'next/image'
import { Lock } from 'lucide-react'
import { useLenis } from 'lenis/react'
import { useTranslations } from 'next-intl'
import { Link, usePathname } from '@/i18n/navigation'
import { FluidButton } from '@/components/ui/fluid-button'

export function AgeGate() {
  const t = useTranslations('ageGate')
  const [isVisible, setIsVisible] = useState(false)
  const [hasHydrated, setHasHydrated] = useState(false)
  const [exitDirection, setExitDirection] = useState<'up' | 'down'>('down')
  const [waitingForPreloader, setWaitingForPreloader] = useState(false)
  const [isDenied, setIsDenied] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  
  const lenis = useLenis()
  const pathname = usePathname()

  useEffect(() => {
    setHasHydrated(true)
    const isVerified = document.cookie.includes('age_verified=true')
    
    if (!isVerified) {
      if (pathname === '/') {
        setWaitingForPreloader(true)
        const handleDone = () => {
          if (!document.cookie.includes('age_verified=true')) {
            setWaitingForPreloader(false)
            setIsVisible(true)
          }
        }
        window.addEventListener('preloader-done', handleDone)
        
        // Fallback to show it eventually if event is missed
        const timeout = setTimeout(handleDone, 8000)
        
        return () => {
          window.removeEventListener('preloader-done', handleDone)
          clearTimeout(timeout)
        }
      } else {
        setIsVisible(true)
      }
    }
  }, [pathname])

  // Lock scroll and videos globally when visible
  useEffect(() => {
    const videos = document.querySelectorAll('video')
    if (isVisible) {
      document.documentElement.style.overflow = 'hidden'
      document.body.style.overflow = 'hidden'
      lenis?.stop()
      videos.forEach(v => v.pause())
    } else {
      document.documentElement.style.overflow = ''
      document.body.style.overflow = ''
      lenis?.start()
      videos.forEach(v => v.play().catch(() => {}))
    }
    return () => {
      document.documentElement.style.overflow = ''
      document.body.style.overflow = ''
      lenis?.start()
      videos.forEach(v => v.play().catch(() => {}))
    }
  }, [isVisible, lenis])

  // Move focus into the dialog when opened so keyboard and screen-reader users land inside it.
  useEffect(() => {
    if (isVisible) {
      dialogRef.current?.focus({ preventScroll: true })
    }
  }, [isVisible, isDenied])

  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !dialogRef.current) return
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    )
    if (focusables.length === 0) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  const handleVerify = () => {
    setExitDirection('down')
    document.cookie = "age_verified=true; max-age=31536000; path=/";
    setTimeout(() => {
      setIsVisible(false)
    }, 50)
  }

  const handleDeny = () => {
    setIsDenied(true)
  }

  const handleGoBack = () => {
    setIsDenied(false)
  }

  if (!hasHydrated || waitingForPreloader) return null

  return (
    <AnimatePresence>
      {isVisible && (
        <div className="fixed inset-0 z-[999999] flex items-end justify-center pointer-events-auto">
          {/* Translucent dark backdrop so the underlying page remains subtly visible while background interaction is blocked */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 bg-black/55"
          />

          {/* Responsive Bottom-Sheet Dialog */}
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="age-gate-title"
            aria-describedby="age-gate-desc"
            tabIndex={-1}
            onKeyDown={handleDialogKeyDown}
            initial={{ y: '100%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: exitDirection === 'up' ? '-100vh' : '100%', opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className="relative z-10 w-full max-w-4xl max-h-[85dvh] overflow-y-auto overflow-x-hidden bg-white text-ink rounded-t-3xl shadow-2xl border-t border-black/10 outline-none"
            data-lenis-prevent="true"
          >
            <div className="px-5 py-4 sm:px-8 sm:py-5 md:px-10 md:py-6">
              {/* Compact Header */}
              <div className="flex items-center justify-between gap-4 pb-3 mb-3.5 border-b border-black/10">
                <div className="relative w-24 sm:w-28 h-7 sm:h-8 pointer-events-none">
                  <Image
                    src="/HelixBio Images/hb-logo.webp"
                    alt="HelixBio"
                    fill
                    priority
                    className="object-contain object-left"
                  />
                </div>
                <span className="font-bold tracking-[0.25em] uppercase text-ink/70 text-[10px] sm:text-xs">
                  {t('restrictedAccess')}
                </span>
              </div>

              <AnimatePresence mode="wait">
                {!isDenied ? (
                  <motion.div
                    key="verify"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 12 }}
                    transition={{ duration: 0.25 }}
                    className="w-full"
                  >
                    <h2
                      id="age-gate-title"
                      className="text-2xl sm:text-3xl md:text-4xl font-black text-ink mb-2.5 tracking-tighter font-heading uppercase leading-none"
                    >
                      {t('titleLine1')} {t('titleLine2')}
                    </h2>

                    <div className="w-12 h-[3px] bg-primary mb-4" />

                    <div className="flex flex-col sm:flex-row w-full gap-2.5 sm:gap-3 max-w-lg mb-4">
                      <div className="flex-1">
                        <FluidButton
                          onClick={handleVerify}
                          text={t('confirmButton')}
                          variant="dark"
                          className="w-full min-w-full"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleDeny}
                        className="flex-1 bg-transparent text-ink border-2 border-ink/20 px-5 py-3 rounded-[10px] font-bold uppercase tracking-[0.2em] text-xs md:text-sm hover:bg-black/5 hover:border-black/50 transition-all active:scale-95 duration-200"
                      >
                        {t('denyButton')}
                      </button>
                    </div>

                    <div
                      id="age-gate-desc"
                      className="text-ink/80 text-xs sm:text-sm leading-snug sm:leading-relaxed mb-3 space-y-2 font-medium"
                    >
                      <p>
                        <strong className="text-ink block mb-0.5 text-[11px] sm:text-xs uppercase tracking-widest">
                          {t('disclaimerLabel')}
                        </strong>
                        {t.rich('disclaimerText', { strong: (chunks) => <strong>{chunks}</strong> })}
                      </p>
                      <p className="font-bold text-ink text-xs sm:text-sm">
                        {t('consentText')}
                      </p>
                    </div>

                    <div className="text-ink/60 text-[10px] uppercase tracking-[0.2em]">
                      {t('agreementPrefix')}{' '}
                      <Link
                        href="/terms-and-conditions"
                        className="hover:text-primary transition-colors underline underline-offset-4 font-bold"
                      >
                        {t('termsLink')}
                      </Link>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="denied"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    className="w-full py-4 flex flex-col items-center text-center mx-auto max-w-md"
                  >
                    <motion.div
                      initial={{ scale: 0, rotate: -180 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: 'spring', damping: 15, delay: 0.1 }}
                      className="w-16 h-16 bg-red-600 rounded-full flex items-center justify-center shadow-[0_0_40px_rgba(220,38,38,0.25)] mb-6"
                    >
                      <Lock className="w-8 h-8 text-white" />
                    </motion.div>

                    <h2
                      id="age-gate-title"
                      className="text-4xl md:text-5xl font-black text-red-600 mb-4 tracking-tighter font-heading uppercase leading-none"
                    >
                      {t('deniedTitle')}
                    </h2>

                    <div className="w-12 h-[4px] bg-red-600 mb-6 mx-auto" />

                    <p
                      id="age-gate-desc"
                      className="text-ink/80 text-sm md:text-base leading-relaxed mb-8 font-medium"
                    >
                      {t('deniedText')}
                    </p>

                    <button
                      type="button"
                      onClick={handleGoBack}
                      className="text-xs sm:text-sm uppercase tracking-[0.2em] font-bold text-ink/50 hover:text-ink transition-colors border-b-2 border-ink/20 pb-1 hover:border-ink"
                    >
                      {t('goBack')}
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
