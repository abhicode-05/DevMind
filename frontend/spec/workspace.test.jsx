import React from 'react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {cleanup, render, screen, fireEvent} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'
import ChatMessage from '../src/components/ChatMessage'
import JobStatus from '../src/components/JobStatus'
import {api} from '../src/services/api'

vi.mock('../src/state',()=>({useApp:()=>({retry:vi.fn()})}))
afterEach(()=>{cleanup(); vi.restoreAllMocks()})
const repo = {owner:'demo',id:'calculator',key:'sample'}
describe('workspace',()=>{
  it('renders only current citations and sanitizes untrusted content',()=>{
    render(<MemoryRouter><ChatMessage repo={repo} files={{'add.py':'return a + b'}}
      message={{role:'ASSISTANT',content:'**Mock AI** <script>alert(1)</script> [bad](javascript:alert) ![img](https://invalid.test)',
      citations:[{path:'add.py',start_line:1,end_line:1,quote:'return a + b'},
        {path:'old.py',start_line:1,end_line:3}]}}/></MemoryRouter>)
    expect(screen.getByRole('link').getAttribute('href')).toContain('file=add.py&start=1&end=1')
    expect(screen.getByText(/Source changed/)).toBeTruthy()
    expect(document.querySelector('script,img')).toBeNull()
  })
  it('shows job progress and requests cancellation',async()=>{
    vi.spyOn(api,'latestJob').mockResolvedValueOnce([{status:'RUNNING',id:'job',progress:35}]).mockResolvedValue([{status:'CANCELLED'}])
    const cancel=vi.spyOn(api,'cancelJob').mockResolvedValue(null)
    render(<JobStatus repo={repo} reload={vi.fn()} empty={false}/>)
    expect((await screen.findByRole('progressbar')).value).toBe(35)
    fireEvent.click(screen.getByText('Cancel job'))
    expect(await screen.findByText(/cancelled/)).toBeTruthy()
    expect(cancel).toHaveBeenCalledWith('sample','job')
  })
  it('offers recovery when status polling fails',async()=>{
    vi.spyOn(api,'latestJob').mockRejectedValueOnce(Error('Unavailable')).mockResolvedValue([])
    render(<JobStatus repo={repo} reload={vi.fn()} empty/>)
    expect((await screen.findByRole('alert')).textContent).toContain('Unavailable')
    fireEvent.click(screen.getByText('Refresh status'))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
