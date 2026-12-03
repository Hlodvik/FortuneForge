import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { OlympusGame } from '../src/OlympusGame'
import { state, result, reply, classic, tumbleWin, councilState, councilResult } from './fixtures'
const audio = vi.hoisted(()=>({preferences:{mode:'muted',volume:0},playCue:vi.fn(),playSequence:vi.fn(),startLoop:vi.fn(),stopLoop:vi.fn(),stopResultCues:vi.fn(),toggleMuted:()=>{},toggleResultsOnly:()=>{},setVolume:()=>{}}))
vi.mock('@fortuneforge/slot-client-core', async actual => ({...await actual<typeof import('@fortuneforge/slot-client-core')>(),
 usePrefersReducedMotion:()=>true, useSlotAudio:()=>audio}))
let root:Root, host:HTMLDivElement
beforeEach(()=>{ vi.clearAllMocks();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true); sessionStorage.clear();host=document.createElement('div');document.body.append(host);root=createRoot(host) })
afterEach(()=>{ act(()=>root.unmount());host.remove();vi.unstubAllGlobals() })
const account={userId:'client-controller-test',balances:{slotsCredits:100}}
it('mounts its own cabinet, admits one paid spin, and presents only the validated server result',async()=>{
 let finish!:(response:Response)=>void
 const fetch=vi.fn(async (_path:string,init?:RequestInit)=>init?.method==='GET'?reply(state()):new Promise<Response>(resolve=>{finish=resolve}))
 await act(async()=>root.render(<OlympusGame account={account} authenticatedFetch={fetch} />))
 const spin=host.querySelector<HTMLButtonElement>('button[aria-label="Spin the reels"]')!
 expect(spin).not.toBeNull();expect(spin.disabled).toBe(false)
 await act(async()=>{spin.click();spin.click()})
 expect(fetch.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1)
 await act(async()=>finish(reply(tumbleWin())))
 expect(host.querySelector('[data-game-busy]')).toBeNull()
 expect(host.textContent).toContain('Balance')
 expect(host.textContent).toContain('97')
 expect(host.querySelectorAll('.slot-reel')).toHaveLength(6)
 expect(host.querySelector('[data-award-kind="total"]')?.textContent).toMatch(/TOTAL WIN.*3[,.]00/)
 expect(audio.playCue).toHaveBeenCalledWith('low-win')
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
 await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Choose Poseidon"]')!.click())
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
 await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === 'How to win')!.click())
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
