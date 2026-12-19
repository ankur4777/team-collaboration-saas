import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {ChatCallEntry,formatCallDuration} from './ChatCallHistory';
import type {ChatVideoCall} from './api';
afterEach(cleanup);
const call:ChatVideoCall={id:'call',chat_id:'chat',caller:'Caller',caller_id:'caller',title:'Video call',started_at:'2026-12-19T09:00:00Z',ended_at:'2026-12-19T09:03:15Z',state:'completed',response:'accepted',duration_seconds:184};
describe('Call history duration',()=>{
  it('formats seconds, minutes and hours',()=>{
    expect(formatCallDuration(0)).toBe('0s');
    expect(formatCallDuration(45)).toBe('45s');
    expect(formatCallDuration(184)).toBe('3m 4s');
    expect(formatCallDuration(3661)).toBe('1h 1m 1s');
  });
  it('shows the saved duration and existing call time for both participants',()=>{
    const {rerender}=render(<ChatCallEntry call={call} userId="caller"/>);
    expect(screen.getByText('Outgoing video call')).toBeTruthy();
    expect(screen.getByText('3m 4s')).toBeTruthy();
    expect(document.querySelector('time')?.dateTime).toBe(call.started_at);
    rerender(<ChatCallEntry call={call} userId="receiver"/>);
    expect(screen.getByText('Incoming video call')).toBeTruthy();
    expect(screen.getByText('3m 4s')).toBeTruthy();
  });
  it('does not show ringing time, missed duration, or fabricate old unknown durations',()=>{
    const {rerender}=render(<ChatCallEntry call={{...call,response:'pending'}} userId="receiver"/>);
    expect(screen.getByText('Missed / unanswered')).toBeTruthy();
    expect(screen.queryByText('3m 4s')).toBeNull();
    rerender(<ChatCallEntry call={{...call,state:'declined',response:'declined'}} userId="receiver"/>);
    expect(screen.queryByText('3m 4s')).toBeNull();
    rerender(<ChatCallEntry call={{...call,state:'ringing',duration_seconds:null}} userId="caller"/>);
    expect(screen.queryByText('0s')).toBeNull();
    rerender(<ChatCallEntry call={{...call,duration_seconds:undefined}} userId="caller"/>);
    expect(screen.queryByText('3m 4s')).toBeNull();
  });
});
