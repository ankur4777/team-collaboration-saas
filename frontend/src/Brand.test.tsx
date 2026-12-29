import {cleanup,fireEvent,render,screen,waitFor,act} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import Brand from './Brand';

afterEach(cleanup);

const logo='/api/organization/company/branding/logo/?v=1';

it('retries the current company logo once even when the refreshed URL is unchanged',async()=>{
  const refresh=vi.fn().mockResolvedValue(logo);
  const {container}=render(<Brand name="Company" logoUrl={logo} onLogoRefresh={refresh}/>);
  const image=()=>container.querySelector('img');
  expect(image()?.getAttribute('src')).toBe(logo);
  fireEvent.error(image()!);
  await waitFor(()=>expect(image()?.getAttribute('src')).toContain('logo_retry='));
  expect(refresh).toHaveBeenCalledTimes(1);
  fireEvent.error(image()!);
  await waitFor(()=>expect(image()).toBeNull());
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Company')).toBeTruthy();
});

it('loads a company logo for a read-only sidebar even if its initial session lacks a logo URL',async()=>{
  const refresh=vi.fn().mockResolvedValue(logo);
  const {container}=render(<Brand name="Company" logoUrl={null} onLogoRefresh={refresh}/>);
  await waitFor(()=>expect(container.querySelector('img')?.getAttribute('src')).toContain('/branding/logo/'));
  expect(screen.queryByLabelText('Upload company logo')).toBeNull();
});

it('ignores an old logo refresh after the company logo changes',async()=>{
  let resolve!: (value:string)=>void;
  const refresh=vi.fn(()=>new Promise<string>(done=>{resolve=done;}));
  const {container,rerender}=render(<Brand name="Company" logoUrl={logo} onLogoRefresh={refresh}/>);
  fireEvent.error(container.querySelector('img')!);
  const newer=logo.replace('v=1','v=2');
  rerender(<Brand name="Company" logoUrl={newer} onLogoRefresh={refresh}/>);
  await act(async()=>resolve(logo));
  expect(container.querySelector('img')?.getAttribute('src')).toBe(newer);
});
