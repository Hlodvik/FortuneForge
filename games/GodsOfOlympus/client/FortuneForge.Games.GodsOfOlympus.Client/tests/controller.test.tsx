import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { OlympusGame } from '../src/OlympusGame'
import { OLYMPUS_FEATURE_BACKDROPS } from '../src/olympusBackdrops'
import { state, result, reply, classic, tumbleWin, councilState, councilResult } from './fixtures'
const audio = vi.hoisted(()=>({preferences:{mode:'muted',volume:0},playCue:vi.fn(),playSequence:vi.fn(),startLoop:vi.fn(),stopLoop:vi.fn(),stopResultCues:vi.fn(),toggleMuted:()=>{},toggleResultsOnly:()=>{},setVolume:()=>{}}))
vi.mock('@fortuneforge/slot-client-core', async actual => ({...await actual<typeof import('@fortuneforge/slot-client-core')>(),
 usePrefersReducedMotion:()=>true, useSlotAudio:()=>audio}))
let root:Root, host:HTMLDivElement
beforeEach(()=>{ vi.clearAllMocks();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true); sessionStorage.clear();localStorage.clear();host=document.createElement('div');document.body.append(host);root=createRoot(host) })
afterEach(()=>{ act(()=>root.unmount());host.remove();vi.unstubAllGlobals() })
const account={userId:'client-controller-test',balances:{slotsCredits:100}}
it('mounts its own cabinet, admits one paid spin, and presents only the validated server result',async()=>{
 let finish!:(response:Response)=>void
 const fetch=vi.fn(async (_path:string,init?:RequestInit)=>init?.method==='GET'?reply(state()):new Promise<Response>(resolve=>{finish=resolve}))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 const spin=host.querySelector<HTMLButtonElement>('button[aria-label="Spin the reels"]')!
 expect(spin).not.toBeNull();expect(spin.disabled).toBe(false)
 expect(host.querySelector('.olympus-game__tumble-total small')!.textContent).toBe('WIN')
 await act(async()=>{spin.click();spin.click()})
 expect(host.querySelector('.olympus-game__tumble-total small')!.textContent).toBe('WIN')
 expect(fetch.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1)
 await act(async()=>finish(reply(tumbleWin())))
 expect(host.querySelector('[data-game-busy]')).toBeNull()
 expect(host.textContent).toContain('Balance')
 expect(host.textContent).toContain('97')
 expect(host.querySelectorAll('.slot-reel')).toHaveLength(6)
 expect(host.querySelector('[data-award-kind="total"]')?.textContent).toMatch(/TOTAL WIN.*3[,.]00/)
 expect(audio.playCue).toHaveBeenCalledWith('low-win')
 expect(host.querySelector('[aria-label="Multiplier 2 times"]')).not.toBeNull()
 expect(host.querySelector('.olympus-game__tumble-total small')!.textContent).toBe('WIN')
})
it('uses the exact saved free wager, including odd averages, instead of the paid picker',async()=>{
 const next={...classic(),isFreeSpin:true,wagerPoints:101}
 const fetch=vi.fn(async (_path:string,init?:RequestInit)=>reply(init?.method==='GET'?{...state(),freeSpinsRemaining:2,freeSpinWagerPoints:101}:next))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 const spin=host.querySelector<HTMLButtonElement>('button[aria-label="Spin the reels"]')!
 await act(async()=>spin.click())
 const post=fetch.mock.calls.find(([,init])=>init?.method==='POST')!
 expect(JSON.parse(String(post[1]!.body))).toMatchObject({wagerPoints:101,useFreeSpin:true,useSpecialBoost:false})
})

it('discards a late paid result after the signed-in account changes',async()=>{
 let finish!:(response:Response)=>void
 const first=vi.fn(async (_path:string,init?:RequestInit)=>init?.method==='GET'?reply(state()):new Promise<Response>(resolve=>{finish=resolve}))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={first} />))
 await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Spin the reels"]')!.click())
 const next=vi.fn(async()=>reply({...state(),slotsCreditsBalance:22}))
 await act(async()=>root.render(<OlympusGame account={{...account,userId:'new-account'}} authenticatedFetch={next} />))
 await act(async()=>finish(reply({...result(),slotsCreditsBalance:999})))
 expect(host.textContent).toMatch(/22[,.]00/);expect(host.textContent).not.toContain('999')
 expect(next).toHaveBeenCalledOnce()
})
it('requires a patron before bonus play and sends the selected choice with the funded free wager', async () => {
 const fetch = vi.fn(async (_path: string, init?: RequestInit) => reply(init?.method === 'GET' ? councilState() : councilResult()))
 await act(async () => root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 const spin = host.querySelector<HTMLButtonElement>('button[aria-label="Spin the reels"]')!
 expect(spin.disabled).toBe(true)
 expect(host.querySelector('.olympus-council-dialog--choosing')).not.toBeNull()
 expect(host.querySelectorAll('.olympus-patron__card-art')).toHaveLength(3)
 expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
 await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Choose Poseidon"]')!.click())
 expect(host.querySelector('.olympus-council-dialog')).toBeNull()
 expect(spin.disabled).toBe(false)
 await act(async () => spin.click())
 const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!
 expect(JSON.parse(String(post[1]!.body))).toMatchObject({ wagerPoints: 12, useFreeSpin: true, god: 'poseidon' })
 expect(host.textContent).toContain('14 FREE SPINS')
 expect(host.querySelectorAll('.slot-reel')).toHaveLength(6)
})
it('returns to an idle spin control after opening and closing its guide', async () => {
 const fetch = vi.fn(async () => reply(state()))
 await act(async () => root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="How to win"]')!.click())
 await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close win guide"]')!.click())
 expect(host.querySelector<HTMLButtonElement>('button[aria-label="Spin the reels"]')!.disabled).toBe(false)
 expect(fetch).toHaveBeenCalledOnce()
})

it('locks wager controls during an admitted spin and Stop reveals it without a second request', async () => {
 let finish!:(response:Response)=>void
 const fetch=vi.fn(async (_path:string,init?:RequestInit)=>init?.method==='GET'?reply(state()):new Promise<Response>(resolve=>{finish=resolve}))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 const increase=host.querySelector<HTMLButtonElement>('[aria-label="Increase bet"]')!
 const picker=host.querySelector<HTMLSelectElement>('[aria-label="Bet amount"]')!
 await act(async()=>increase.click())
 const chosen=Number(picker.selectedOptions[0].value)
 expect(chosen).toBe(6)
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Spin the reels"]')!.click())
 expect(increase.disabled).toBe(true);expect(host.querySelector('[aria-label="Bet amount"]')).toBeNull()
 expect(audio.startLoop).toHaveBeenCalledWith('ambience')
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Stop the spin"]')!.click())
 expect(host.querySelector<HTMLButtonElement>('[aria-label="Revealing the result"]')!.disabled).toBe(true)
 expect(fetch.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1)
 const post=fetch.mock.calls.find(([,init])=>init?.method==='POST')!
 const {wagerPoints}=JSON.parse(String(post[1]!.body))
 await act(async()=>finish(reply({...tumbleWin(),wagerPoints})))
 expect(host.querySelector<HTMLSelectElement>('[aria-label="Bet amount"]')!.disabled).toBe(false)
 expect(host.querySelector<HTMLButtonElement>('[aria-label="Spin the reels"]')!.disabled).toBe(false)
})

it('uses bonus music for a funded Council spin and releases all loops when leaving the game', async () => {
 const fetch=vi.fn(async (_path:string,init?:RequestInit)=>reply(init?.method==='GET'?councilState():councilResult()))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Choose Poseidon"]')!.click())
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Spin the reels"]')!.click())
 expect(audio.startLoop).toHaveBeenCalledWith('special-ambience')
 expect(audio.startLoop).not.toHaveBeenCalledWith('ambience')
 expect(audio.playCue).toHaveBeenCalledWith('special-reel-stop')
 await act(async()=>root.render(null))
 for(const cue of ['ambience','special-ambience','win-count','reel-spin','special-reel-spin']) expect(audio.stopLoop).toHaveBeenCalledWith(cue)
})

it('mutes only the music while keeping spin and result cues available', async () => {
 const fetch=vi.fn(async (_path:string,init?:RequestInit)=>reply(init?.method==='GET'?state():tumbleWin()))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Sound"]')!.click())
 const dialog=host.querySelector('[role="dialog"]')!
 expect(dialog.querySelector('input[type="range"]')).not.toBeNull()
 const switches=dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
 expect(dialog.textContent).toContain('Mute music');expect(dialog.textContent).toContain('Mute all')
 await act(async()=>switches[0].click())
 expect(switches[0].checked).toBe(true)
 expect(audio.stopLoop).toHaveBeenCalledWith('ambience')
 expect(audio.stopLoop).toHaveBeenCalledWith('special-ambience')
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Close sound settings"]')!.click())
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Spin the reels"]')!.click())
 expect(audio.startLoop).not.toHaveBeenCalledWith('ambience')
 expect(audio.startLoop).toHaveBeenCalledWith('reel-spin')
 expect(audio.playCue).toHaveBeenCalledWith('lever-pull')
 expect(audio.playCue).toHaveBeenCalledWith('low-win')
 expect(fetch.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1)
})

it('opens and closes congratulations without playing the bonus trumpet fanfare', async () => {
 const before=councilState()
 before.freeSpinsRemaining=1;before.divine={...before.divine!,god:'zeus',played:7,remaining:1}
 const complete=councilResult()
 complete.freeSpinsRemaining=0;complete.freeSpinWagerPoints=null
 complete.divine={...complete.divine!,god:'zeus',remaining:0,wagerPoints:0,played:8,awardedPoints:96}
 complete.payout={totalPoints:96,paylines:[]}
 complete.olympusTumble={...complete.olympusTumble!,totalPoints:96,baseTotalPoints:0,
  divine:{...complete.olympusTumble!.divine!,power:null,promisePoints:96,
   context:{...complete.olympusTumble!.divine!.context,god:'zeus',spinsPlayed:7,spinsRemaining:1}}}
 const fetch=vi.fn(async (_path:string,init?:RequestInit)=>reply(init?.method==='GET'?before:complete))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 expect(host.querySelector<HTMLElement>('.olympus-game')!.style.getPropertyValue('--olympus-backdrop')).toContain(OLYMPUS_FEATURE_BACKDROPS.zeus)
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Spin the reels"]')!.click())
 expect(host.querySelector('.olympus-celebration')).not.toBeNull()
 expect(host.querySelector<HTMLElement>('.olympus-game')!.style.getPropertyValue('--olympus-backdrop')).not.toContain(OLYMPUS_FEATURE_BACKDROPS.zeus)
 expect(audio.stopResultCues).toHaveBeenCalled()
 for(const cue of ['bonus-entry','bonus-retrigger','bonus-complete'])expect(audio.playCue).not.toHaveBeenCalledWith(cue)
 const stopped=audio.stopResultCues.mock.calls.length
 await act(async()=>host.querySelector<HTMLButtonElement>('.olympus-celebration button')!.click())
 expect(host.querySelector('.olympus-celebration')).toBeNull()
 expect(audio.stopResultCues.mock.calls.length).toBeGreaterThan(stopped)
})

it.each(['zeus','poseidon','hades'] as const)('shows %s scenery after patron choice without submitting a wager', async god => {
 const fetch=vi.fn(async()=>reply(councilState()))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 const game=host.querySelector<HTMLElement>('.olympus-game')!
 expect(game.style.getPropertyValue('--olympus-backdrop')).not.toContain(OLYMPUS_FEATURE_BACKDROPS[god])
 await act(async()=>host.querySelector<HTMLButtonElement>(`[aria-label="Choose ${god[0].toUpperCase()+god.slice(1)}"]`)!.click())
 expect(game.style.getPropertyValue('--olympus-backdrop')).toContain(OLYMPUS_FEATURE_BACKDROPS[god])
 expect(game.getAttribute('data-council')).toBe(god)
 expect(fetch).toHaveBeenCalledOnce()
})

it.each(['zeus','poseidon','hades'] as const)('restores %s scenery and retains its power sound on the server-awarded feature', async god => {
 const before=councilState();before.divine={...before.divine!,god}
 const next=councilResult();next.divine={...next.divine!,god}
 const divine=next.olympusTumble!.divine!
 divine.context={...divine.context,god};divine.power={...divine.power!,god}
 const fetch=vi.fn(async(_path:string,init?:RequestInit)=>reply(init?.method==='GET'?before:next))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 expect(host.querySelector<HTMLElement>('.olympus-game')!.style.getPropertyValue('--olympus-backdrop')).toContain(OLYMPUS_FEATURE_BACKDROPS[god])
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Spin the reels"]')!.click())
 expect(audio.playCue).toHaveBeenCalledWith(`patron-${god}`)
 expect(fetch.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1)
})
