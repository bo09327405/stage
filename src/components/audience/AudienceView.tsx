import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useServerNow } from '../../hooks/useServerNow'
import { liveNode } from '../../services/liveCamera'
import { activeList, activeStartAt, cueTargets, showClock } from '../../types/cue'
import { LiveLayer } from './LiveCamera'
import { setListenOnly } from '../../services/audioSession'
import { useAudienceChannel } from '../../hooks/useAudienceChannel'
import { useVibrationCues } from '../../hooks/useVibrationCues'
import { useXrPreload } from '../../hooks/useXrPreload'
import { primeAudienceVoice, useAudienceVoice } from '../../services/audienceVoice'
import { hapticMode, playVibration } from '../../services/vibration'
import { audiencePushStatus, disableAudiencePush, enableAudiencePush, syncAudiencePush, type AudiencePushStatus } from '../../services/audiencePush'
import { channelColor, channelLabel, reachesChannel, type Announcement } from '../../types/channels'
import { GroupPicker } from './GroupPicker'
import { HeadTrackingGate } from './HeadTrackingGate'
import { useTheatreEngine } from '../../hooks/useTheatreEngine'
import { stageAudio } from '../../services/audioEngine'
import { useAnnouncePresence } from '../../services/presence'
import { useFullscreen } from '../../hooks/useFullscreen'
import { useLivePointer } from '../../services/projects'
import { getAudienceId } from '../../services/uploads'
import { versionPath, type ShowRef } from '../../types/project'
import { StageDisplay } from './StageDisplay'

/** A computer with a mouse (a projector laptop, a desktop browser) rather than a phone or tablet. */
const isDesktop = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches

// Keep phone screens awake during the show where supported (needs HTTPS).
async function requestWakeLock() {
  try {
    await navigator.wakeLock?.request('screen')
  } catch {
    // Not supported or denied; harmless.
  }
}

/**
 * Audience page. Follows whichever version the console put "on air" (/live), unless the URL
 * pins one with ?project=…&version=… (handy for rehearsing a non-live version on a test phone).
 */
export function AudienceView({ pinned }: { pinned: ShowRef | null }) {
  // The audience only listens: no show microphone, ever (see services/audioSession.ts).
  useEffect(() => {
    setListenOnly(true)
    return () => setListenOnly(false)
  }, [])
  const live = useLivePointer()
  const show: ShowRef | null = pinned ?? (live ? { projectId: live.projectId, versionId: live.versionId } : null)
  const [audienceId] = useState(getAudienceId)

  return (
    <div className="fixed inset-0 overflow-hidden bg-black text-white select-none">
      {show ? (
        // Re-mount per version so engine state never leaks between shows.
        <ShowStage key={versionPath(show)} show={show} audienceId={audienceId} />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-6 px-6 text-center">
          <span className="text-sm tracking-[0.4em] text-white/50">THEATRE</span>
          <p className="text-white/50">{live === undefined ? '連線中…' : '目前沒有上線中的演出'}</p>
          <AudienceCode code={audienceId} large />
        </div>
      )}
    </div>
  )
}

function ShowStage({ show, audienceId }: { show: ShowRef; audienceId: string }) {
  const { showState, connected, serverNow, loaded } = useTheatreEngine('audience', { basePath: versionPath(show) })
  // Audience group (Ch 1 … Ch N): chosen on this device, valid for the current grouping only.
  const grouping = useAudienceChannel(show.projectId, showState.channels, audienceId)
  const { channel } = grouping
  useAnnouncePresence(show, audienceId, channel)
  useEffect(() => stageAudio.setChannel(channel), [channel])
  const [entered, setEntered] = useState(stageAudio.isUnlocked)
  // Vibration cues and Pre-Wait reminders (motor on Android, Web Audio thumps on iPhone).
  useVibrationCues(showState, serverNow, audienceId, channel, entered)
  // XR cues: fetch the standby scene's models and panorama now, so GO shows it at once (this group's cues only).
  useXrPreload(showState, audienceId, channel)
  // Live voice from the operator to this group (receive-only; needs the page's tap to be allowed to play).
  const voice = useAudienceVoice(versionPath(show), audienceId, entered)
  // Live camera cue: once its Pre-Wait is over, a full-screen layer takes over this phone (camera or viewer).
  const liveCues = activeList(showState).filter((a) => a.cue.type === 'AUDIENCE_LIVE' && a.stopAt == null && cueTargets(a.cue, audienceId, channel))
  const liveTick = useServerNow(serverNow, liveCues.length > 0, 250)
  const liveInst = entered ? liveCues.findLast((a) => showClock(showState, liveTick) >= activeStartAt(a)) : undefined
  const [banner, setBanner] = useState<Announcement | null>(null)
  const seenAnnounce = useRef<string | null | undefined>(undefined)
  const [pushState, setPushState] = useState<AudiencePushStatus>(() => audiencePushStatus())
  const [pushError, setPushError] = useState<string | null>(null)
  const [hapticNote, setHapticNote] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const fullscreen = useFullscreen()
  const toggleFullscreen = fullscreen.toggle
  const isFullscreen = fullscreen.isFullscreen
  const enterFullscreen = () => {
    if (!fullscreen.supported || isFullscreen) return
    // iPhone Safari and some embedded browsers refuse; the page is already full-viewport.
    fullscreen.enter().catch(() => {})
  }
  // In full screen on a computer the mouse pointer hides after a moment of stillness (projection).
  const [cursorIdle, setCursorIdle] = useState(false)
  useEffect(() => {
    if (!isDesktop || !isFullscreen) return
    let timer = window.setTimeout(() => setCursorIdle(true), 2500)
    const onMove = () => {
      setCursorIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setCursorIdle(true), 2500)
    }
    window.addEventListener('mousemove', onMove)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('mousemove', onMove)
      setCursorIdle(false)
    }
  }, [isFullscreen])
  // The show fills the screen; one tap on it brings up the tools (ID, group, tests, alerts) for a few seconds.
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (!menu) return
    const timer = window.setTimeout(() => setMenu(false), 10_000)
    return () => window.clearTimeout(timer)
  }, [menu])

  useEffect(() => {
    stageAudio.onBlocked = setBlocked
  }, [])

  // Studio-bound cues load their mix from this project; render the standby one ahead of GO.
  useEffect(() => stageAudio.setProject(show.projectId), [show.projectId])
  useEffect(() => stageAudio.prepare(showState.standbyCue), [showState.standbyCue])

  // Feed every state change to the audio engine (it ignores everything until unlocked).
  useEffect(() => {
    stageAudio.sync(showState.active, showState.pausedAt)
  }, [showState.active, showState.pausedAt, entered, channel])

  useEffect(() => {
    stageAudio.setMaster(showState.masterVolume, showState.dim, showState.muted, showState.dimDb)
  }, [showState.masterVolume, showState.dim, showState.muted, showState.dimDb, entered])

  useEffect(() => {
    stageAudio.stopHits(showState.hitStop)
  }, [showState.hitStop])

  // Live effects and fader levels from the console's control panel.
  useEffect(() => stageAudio.setFx(showState.fx), [showState.fx, entered])
  useEffect(() => stageAudio.setLive({ xfade: showState.xfade, hitLevels: showState.hitLevels, execLevels: showState.execLevels }), [showState.xfade, showState.hitLevels, showState.execLevels, entered])

  useEffect(() => {
    stageAudio.playHit(showState.hit)
  }, [showState.hit])

  // Leaving this version (live switched elsewhere) silences whatever it was playing.
  useEffect(() => () => stageAudio.sync({}), [])

  // Computers: F toggles full screen (Esc leaves it, as browsers do).
  useEffect(() => {
    if (!isDesktop || !entered) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'f' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable="true"]')) return
      toggleFullscreen().catch(() => {})
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [entered, toggleFullscreen])

  // Wake locks are released when the tab is hidden; re-acquire on return.
  useEffect(() => {
    if (!entered) return
    const onVisible = () => document.visibilityState === 'visible' && requestWakeLock()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [entered])

  // One-way announcements from the operator: chime, vibration, spoken text and an on-screen banner.
  // The first snapshot is only a baseline, so an old announcement doesn't replay on every load.
  useEffect(() => {
    if (!loaded) return
    const a = showState.announce
    if (seenAnnounce.current === undefined) {
      seenAnnounce.current = a?.id ?? null
      return
    }
    if (!a || a.id === seenAnnounce.current) return
    seenAnnounce.current = a.id
    if (serverNow() - a.at > 30_000 || !reachesChannel([a.channel], channel)) return
    setBanner(a)
    if (a.tone) stageAudio.chime()
    if (a.vibrate) navigator.vibrate?.([300, 120, 300, 120, 600])
    if (a.speak && a.text && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(a.text)
      u.lang = 'zh-TW'
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(u)
    }
    const timer = window.setTimeout(() => setBanner((b) => (b?.id === a.id ? null : b)), 9000)
    return () => window.clearTimeout(timer)
  }, [showState.announce, loaded, channel, serverNow])

  // Keep the stored push subscription pointing at this device's current group.
  useEffect(() => {
    syncAudiencePush(show, audienceId, channel ?? 'channel_all').catch(() => {})
  }, [show, audienceId, channel])

  // Tap = the gesture browsers need: ask for notification permission (background vibration / announcements).
  // Not on a computer: its permission prompt would knock the page out of full screen, and a projector needs no alerts.
  const askNotifications = (group: string | null) => {
    if (isDesktop || audiencePushStatus() !== 'off') return
    enableAudiencePush(show, audienceId, group ?? 'channel_all')
      .catch(() => {})
      .finally(() => setPushState(audiencePushStatus()))
  }

  const handleEnter = () => {
    // Full screen first, while this click still counts as a user gesture.
    enterFullscreen()
    askNotifications(channel)
    // unlock() must run synchronously inside this tap for iOS to allow audio.
    stageAudio.unlock(serverNow, audienceId, true)
    primeAudienceVoice() // so the operator's live voice may play later
    // Speech needs one utterance started inside a tap on iPhone before later announcements may speak.
    try {
      window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''))
    } catch {
      // No speech support; announcements still chime and show.
    }
    setEntered(true)
    setMenu(true) // show the tools (group / switch) briefly so people know where they are
    requestWakeLock()
  }

  if (!loaded) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-white/50">
        <span className="text-sm tracking-[0.4em]">THEATRE</span>
        <span className="text-sm">連線中…</span>
      </div>
    )
  }
  // Grouped show and no valid group yet: pick one first (a ?group=N link only needs a confirming tap).
  if (grouping.needsPick) {
    return (
      <GroupPicker
        count={showState.channels.count}
        linked={grouping.linked}
        current={grouping.switching ? channel : null}
        onPick={(group) => {
          askNotifications(group)
          grouping.choose(group)
        }}
        onCancel={grouping.switching ? grouping.cancelSwitch : undefined}
      />
    )
  }

  const groupBadge = channel && (
    <span
      className="pointer-events-auto flex items-center gap-2 rounded-full border-2 px-4 py-1.5 text-sm font-bold shadow-lg backdrop-blur"
      style={{ borderColor: channelColor(channel), background: `${channelColor(channel)}26`, color: '#fff' }}
      data-audience-group={channel}
    >
      📍 您已加入：{channelLabel(channel).replace('Ch ', '第 ')}{channel ? ' 組' : ''}
      {grouping.assigned && <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold">由工作人員指派</span>}
      {grouping.canSwitch && (
        <button type="button" onClick={(e) => {
            e.stopPropagation()
            grouping.startSwitch()
          }} className="ml-1 min-h-8 rounded-full bg-white/25 px-3 text-xs font-semibold" data-audience-switch>
          換組
        </button>
      )}
    </span>
  )

  return (
    <>
      {entered ? (
        <div
          className={`h-full w-full ${cursorIdle ? 'cursor-none' : ''}`}
          onClick={() => setMenu((m) => !m)}
          onDoubleClick={() => isDesktop && toggleFullscreen().catch(() => {})}
          data-audience-stage
        >
          <StageDisplay showState={showState} serverNow={serverNow} audienceId={audienceId} audienceChannel={channel} show={show} />
        </div>
      ) : (
        <div role="button" tabIndex={0} onClick={handleEnter} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && handleEnter()} className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-6">
          <span className="text-sm tracking-[0.4em] text-white/50">THEATRE</span>
          <span className="rounded-full border border-white/60 px-10 py-4 text-xl tracking-widest">進入演出</span>
          <span className="text-xs text-white/40">{isDesktop ? '進入後會全螢幕播放；按 F 或點兩下畫面可切換，Esc 離開' : '請開啟手機聲音（關閉靜音模式）'}</span>
          {groupBadge}
          <AudienceCode code={audienceId} large />
        </div>
      )}

      <AnimatePresence>
        {liveInst && (
          <motion.div key={liveInst.instanceId} className="absolute inset-0 z-30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
            <LiveLayer node={liveNode(versionPath(show), liveInst.instanceId)} cue={liveInst.cue} audienceId={audienceId} />
          </motion.div>
        )}
      </AnimatePresence>

      {entered && menu && (
        <div className="pointer-events-none absolute top-[max(0.75rem,env(safe-area-inset-top))] left-3">
          <AudienceCode code={audienceId} />
        </div>
      )}
      {entered && menu && (
        <p className="pointer-events-none absolute inset-x-0 bottom-[max(0.5rem,env(safe-area-inset-bottom))] text-center text-[10px] text-white/30">再點一下螢幕可收起選單</p>
      )}
      {entered && menu && groupBadge && (
        <div className="pointer-events-none absolute inset-x-0 top-[max(2.75rem,calc(env(safe-area-inset-top)+2rem))] flex justify-center px-3">{groupBadge}</div>
      )}

      {/* Connection light: green = live; amber = reconnecting (Firebase retries on its own) */}
      {entered && menu && (
        <span
          className={`pointer-events-none absolute top-[max(0.9rem,env(safe-area-inset-top))] right-12 flex items-center gap-1.5 text-[10px] ${connected ? 'text-go/80' : 'text-standby'}`}
          data-audience-connection={connected ? 'online' : 'offline'}
        >
          <span className={`h-2 w-2 rounded-full ${connected ? 'bg-go' : 'animate-pulse bg-standby'}`} />
          {connected ? '已連線' : '重新連線中…'}
        </span>
      )}

      {/* Haptic self-test: shows which mechanism this phone really has */}
      {entered && menu && (
        <div className="absolute right-3 bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+3.5rem))] flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => {
              const r = playVibration({ vibrationCount: 3, vibrationDuration: 400, vibrationInterval: 200 }, stageAudio.context)
              setHapticNote(
                r === 'vibrate' ? '✓ 手機震動馬達' : r === 'audio' ? '✓ 此手機（iPhone/iPad）不能網頁震動，已改用「咚咚」聲' : '⚠ 無法震動也無聲音：請確認非靜音、音量已開',
              )
              window.setTimeout(() => setHapticNote(null), 6000)
            }}
            className="min-h-10 rounded-full bg-white/10 px-4 text-[11px] text-white/60 active:bg-white/20"
            data-audience-haptic-test
          >
            📳 測試震動（{hapticMode() === 'vibrate' ? '馬達' : '聲音模擬'}）
          </button>
          {hapticNote && <span className="max-w-[16rem] rounded-lg bg-black/70 px-2 py-1 text-right text-[10px] text-white/70">{hapticNote}</span>}
        </div>
      )}
      {entered && menu && voice.connected && (
        <span className="pointer-events-none absolute inset-x-0 bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+3.5rem))] mx-auto w-fit rounded-full bg-black/60 px-3 py-1 text-[11px] text-white/60 backdrop-blur" data-audience-voice="connected">
          🎙 現場語音已連線（只收聽）
        </span>
      )}

      {/* Background alerts (notification + vibration while the page is hidden / phone locked) */}
      {entered && menu && (pushState === 'off' || pushState === 'on' || pushState === 'needs-install') && (
        <div className="absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-1 px-4">
          {pushState === 'needs-install' ? (
            <p className="max-w-xs rounded-lg bg-black/60 px-3 py-2 text-center text-[11px] leading-relaxed text-white/50">🔔 想在鎖屏時也收到震動通知：Safari「分享 → 加入主畫面」後，從主畫面開啟（iOS 16.4+）</p>
          ) : (
            <button
              type="button"
              onClick={async () => {
                setPushError(null)
                try {
                  if (pushState === 'on') await disableAudiencePush(show, audienceId)
                  else await enableAudiencePush(show, audienceId, channel ?? 'channel_all')
                } catch (err) {
                  setPushError((err as Error).message)
                }
                setPushState(audiencePushStatus())
              }}
              className={`min-h-11 rounded-full px-5 text-xs font-semibold ${pushState === 'on' ? 'bg-white/10 text-white/50' : 'bg-white/90 text-black'}`}
              data-audience-push
            >
              {pushState === 'on' ? '🔔 背景通知已開啟' : '🔔 開啟背景通知與震動'}
            </button>
          )}
          {pushError && <span className="text-[11px] text-red-400">{pushError}</span>}
        </div>
      )}

      {/* Announcement from the operator */}
      {banner && (
        <button
          type="button"
          onClick={() => setBanner(null)}
          className="absolute inset-x-3 top-[max(5rem,calc(env(safe-area-inset-top)+4rem))] z-20 rounded-2xl border border-white/30 bg-black/80 p-4 text-left shadow-2xl backdrop-blur-xl"
          data-audience-announcement
        >
          <span className="text-[11px] font-bold tracking-widest text-standby">📢 現場通知</span>
          <span className="mt-1 block text-lg font-semibold text-white">{banner.text || '請看畫面'}</span>
        </button>
      )}

      {entered && <HeadTrackingGate />}

      {entered && blocked && (
        <button
          onClick={() => stageAudio.resume()}
          className="absolute inset-x-0 bottom-8 mx-auto w-fit rounded-full bg-white px-6 py-3 text-sm font-semibold text-black"
        >
          🔊 點一下開啟聲音
        </button>
      )}

      {/* Computers always get a clear way back into full screen; phones get it with the menu. */}
      {entered && (menu || isDesktop) && fullscreen.supported && !isFullscreen && (
        <button
          type="button"
          onClick={enterFullscreen}
          className={
            isDesktop
              ? 'absolute right-3 bottom-3 z-10 min-h-10 rounded-full bg-white/15 px-4 text-sm font-semibold text-white/85 backdrop-blur hover:bg-white/25'
              : 'absolute top-3 right-3 rounded px-2 py-1 text-xs text-white/30 hover:text-white/70'
          }
          aria-label="全螢幕"
          data-audience-fullscreen
        >
          {isDesktop ? '⛶ 全螢幕播放（F）' : '⛶'}
        </button>
      )}

      {entered && !connected && (
        <div className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 text-xs text-red-400/80">○ 連線中斷，重新連線中…</div>
      )}
    </>
  )
}

/** The device's seat-style code, so audience members can tell the operator who they are. */
function AudienceCode({ code, large = false }: { code: string; large?: boolean }) {
  if (large) {
    return (
      <span className="mt-4 flex flex-col items-center gap-1">
        <span className="text-[10px] tracking-[0.3em] text-white/35">你的識別碼</span>
        <span className="rounded-xl border border-white/20 px-5 py-2 font-mono text-3xl font-bold tracking-[0.35em] text-white/90">
          {code}
        </span>
      </span>
    )
  }
  return (
    <span className="rounded-md bg-white/[0.08] px-2 py-1 font-mono text-[11px] font-semibold tracking-[0.25em] text-white/45">
      {code}
    </span>
  )
}
