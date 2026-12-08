import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createOlympusApi, isOlympusResult, isOlympusState } from '../src/api'
import { state, result, reply, classic, tumbleWin, councilState, councilResult } from './fixtures'
import { olympusPatrons } from '../src/divine'
beforeEach(()=>sessionStorage.clear())
it('describes the actual recorded powers of a carried Council and the new powers for v8', () => {
 const legacy=councilState().divine!
 expect(olympusPatrons(legacy)[0].description).toContain('or wilds')
 expect(olympusPatrons(legacy)[1].description).toContain('two wilds')
 expect(olympusPatrons(legacy)[2].description).not.toContain('pay more')
 const current=olympusPatrons({...legacy,mathVersion:'olympus-divine-v8'})
 expect(current[0].description).not.toContain('wilds')
 expect(current[1].description).toContain('wave of wilds')
 expect(current[2].description).toContain('pay more')
})
it.each(['olympus-divine-v7','olympus-divine-v8'])('accepts an eight-spin %s Council with the forty-spark terms supplied by the server', mathVersion => {
 const legacy = councilResult()
 const current = { ...legacy, freeSpinsRemaining: 7,
   councilRules: { ...legacy.councilRules!, chargeTarget: 40, initialSpins: 8 },
   divine: { ...legacy.divine!, remaining: 7, mathVersion },
   olympusTumble: { ...legacy.olympusTumble!, divine: { ...legacy.olympusTumble!.divine!,
     context: { ...legacy.olympusTumble!.divine!.context, spinsRemaining: 8 } } } }
 expect(isOlympusResult(current)).toBe(true)
 expect(isOlympusResult({ ...current, divine: { ...current.divine, fundingRemainderPoints: 20 } })).toBe(true)
 expect(isOlympusResult({ ...current, divine: { ...current.divine, fundingRemainderPoints: 40 } })).toBe(false)
 expect(isOlympusResult({ ...current, divine: { ...current.divine, fundingRemainderPoints: -1 } })).toBe(false)
 expect(isOlympusResult({ ...current, olympusTumble: { ...current.olympusTumble,
   divine: { ...current.olympusTumble.divine, freeSpinsAwarded: 15 } } })).toBe(false)
})
it('accepts server-owned v6 meter terms while preserving v5 bonus recovery', () => {
 const legacy = councilState()
 expect(isOlympusState(legacy)).toBe(true)
 const current = { ...legacy, councilRules: { ...legacy.councilRules!, chargeTarget: 100 },
   divine: { ...legacy.divine!, charge: 99, fundedWagerPoints: 1188, mathVersion: 'olympus-divine-v6' } }
 expect(isOlympusState(current)).toBe(true)
 expect(isOlympusState({ ...current, divine: { ...current.divine, charge: 100 } })).toBe(false)
 expect(isOlympusState({ ...current, divine: { ...current.divine, mathVersion: 'unknown' } })).toBe(false)
 const settled = councilResult()
 expect(isOlympusResult({ ...settled, councilRules: current.councilRules,
   divine: { ...settled.divine!, mathVersion: 'olympus-divine-v6' } })).toBe(true)
})
describe('Olympus package paid contract',()=>{
 it('accepts its own server board and rejects malformed identities, coordinates and totals',()=>{
  expect(isOlympusResult(result())).toBe(true)
  expect(isOlympusResult({...result(),gameId:'foreign'})).toBe(false)
  expect(isOlympusResult({...result(),pointValueInCents:1})).toBe(false)
  expect(isOlympusResult({...result(),slotsCreditsBalance:-1})).toBe(false)
  expect(isOlympusResult({...result(),reels:[['made-up']]})).toBe(false)
  expect(isOlympusResult({...result(),payout:{totalPoints:1,paylines:[]}})).toBe(false)
 })
 it('persists the exact paid operation after a lost reply and replays only that operation',async()=>{
  let lost=true
  const posts: RequestInit[]=[]
  const fetch=vi.fn(async (_path:string,init?:RequestInit)=>{
    if(init?.method==='GET')return reply(state())
    posts.push(init!);if(lost)throw Error('lost reply');return reply(result())
  })
  const first=createOlympusApi(fetch,'recovery-player');await first.state()
  await expect(first.spin(12,false)).rejects.toThrow('lost reply')
  await expect(first.spin(20,false)).rejects.toThrow('Resume')
  const restored=createOlympusApi(fetch,'recovery-player');await restored.state();lost=false
  await restored.resume()
  expect(posts).toHaveLength(2);expect(posts[1]).toEqual(posts[0]);expect(restored.pending()).toBeUndefined()
  expect(JSON.parse(String(posts[0].body))).toEqual({gameId:'gods-of-olympus-v1',wagerPoints:12,useFreeSpin:false,useSpecialBoost:false})
  expect(new Headers(posts[0].headers).get('X-FortuneForge-Expected-Account')).toBe('recovery-player')
 })
 it('keeps a malformed or mismatched settled reply recoverable and isolates accounts',async()=>{
  const fetch=vi.fn(async (_path:string,init?:RequestInit)=>reply(init?.method==='GET'?state():{...result(),wagerPoints:20}))
  const api=createOlympusApi(fetch,'one');await api.state();await expect(api.spin(12,false)).rejects.toThrow('mismatched')
  expect(api.pending()?.wagerPoints).toBe(12);expect(createOlympusApi(fetch,'two').pending()).toBeUndefined()
 })
 it('adopts a server-admitted operation and refuses new paid play without prepared support',async()=>{
  const operation={operationId:'saved-server-operation-0001',wagerPoints:101,useFreeSpin:true,useSpecialBoost:false}
  const fetch=vi.fn(async()=>reply({...state(),freeSpinsRemaining:2,freeSpinWagerPoints:101,pendingOperation:operation}))
  const api=createOlympusApi(fetch,'adopt');await api.state();expect(api.pending()).toEqual(operation)
  const unavailable=createOlympusApi(async()=>Response.json(state()),'unavailable');await unavailable.state()
  await expect(unavailable.spin(12,false)).rejects.toThrow('unavailable');expect(unavailable.pending()).toBeUndefined()
 })
 it('preserves odd funded wagers and never boosts a free round',async()=>{
  const free={...classic(),isFreeSpin:true,wagerPoints:101}
  const fetch=vi.fn(async (_path:string,init?:RequestInit)=>reply(init?.method==='GET'?{...state(),freeSpinsRemaining:2,freeSpinWagerPoints:101}:free))
  const api=createOlympusApi(fetch,'funded');await api.state();await expect(api.spin(101,true,true)).rejects.toThrow('wager')
  await expect(api.spin(101,true)).resolves.toMatchObject({wagerPoints:101,isFreeSpin:true})
 })
})
it('retains the patron choice and exact free operation across a lost reply and a fresh API client', async () => {
 let lost = true
 const posts: RequestInit[] = []
 const fetch = vi.fn(async (_path: string, init?: RequestInit) => {
  if (init?.method === 'GET') return reply(councilState())
  posts.push(init!); if (lost) throw Error('lost bonus reply')
  return reply(councilResult())
 })
 const first = createOlympusApi(fetch, 'council-recovery-player'); await first.state()
 await expect(first.spin(12, true, false, 'poseidon')).rejects.toThrow('lost bonus reply')
 const restored = createOlympusApi(fetch, 'council-recovery-player'); await restored.state(); lost = false
 await expect(restored.resume()).resolves.toMatchObject({ isFreeSpin: true, divine: { god: 'poseidon', remaining: 14 } })
 expect(posts).toHaveLength(2); expect(posts[1]).toEqual(posts[0])
 expect(JSON.parse(String(posts[0].body))).toMatchObject({ god: 'poseidon', useFreeSpin: true })
 expect(restored.pending()).toBeUndefined()
})
it('validates patron mutations and rejects duplicated positions, altered totals and inconsistent bonus banks', () => {
 expect(isOlympusResult(councilResult())).toBe(true)
 for (const mutate of [
  (v: ReturnType<typeof councilResult>) => { v.olympusTumble!.divine!.power!.positions.push({reel: 0, row: 0}) },
  (v: ReturnType<typeof councilResult>) => { v.olympusTumble!.divine!.power!.reels[3][2] = 'ACE' },
  (v: ReturnType<typeof councilResult>) => { v.olympusTumble!.divine!.promisePoints = 96 },
  (v: ReturnType<typeof councilResult>) => { v.divine!.remaining = 30 },
 ]) { const value = councilResult(); mutate(value); expect(isOlympusResult(value)).toBe(false) }
})
it('validates every tumble award, clear, refill and multiplier against the settled presentation',()=>{
 const win=tumbleWin();expect(isOlympusResult(win)).toBe(true)
 for(const mutate of [
  (v:ReturnType<typeof tumbleWin>)=>{v.olympusTumble!.multiplier=3},
  (v:ReturnType<typeof tumbleWin>)=>{v.olympusTumble!.steps[0].cleared[0]={reel:8,row:0}},
  (v:ReturnType<typeof tumbleWin>)=>{v.olympusTumble!.steps[0].dropRows[1][4]=3},
  (v:ReturnType<typeof tumbleWin>)=>{v.olympusTumble!.steps[0].reels[1][4]='J'},
 ]){const value=structuredClone(win);mutate(value);expect(isOlympusResult(value)).toBe(false)}
})
