import test from 'node:test';
import assert from 'node:assert/strict';
import {currentTheme,themeName,watchTheme} from '../lib/system-theme.js';

test('System theme accepts only WeChat light and dark values',()=>{
  assert.equal(themeName('dark'),'dark');
  assert.equal(themeName('light'),'light');
  assert.equal(themeName(undefined),'dark');  assert.equal(themeName(null),'dark');
  assert.equal(currentTheme({getSystemSetting:()=>({theme:'dark'})}),'dark');
  assert.equal(currentTheme({getAppBaseInfo:()=>({theme:'dark'}),getSystemSetting:()=>({theme:'light'})}),'dark');
});

test('System theme changes update the page and unregister with it',()=>{
  let listener, removed;
  const api={
    onThemeChange(callback){listener=callback;},
    offThemeChange(callback){removed=callback;},
  };
  const observed=[];
  const stop=watchTheme(api,value=>observed.push(value));
  listener({theme:'dark'});listener({theme:'light'});listener({theme:'unknown'});
  assert.deepEqual(observed,['dark','light','dark']);
  stop();assert.equal(removed,listener);
});

test('System theme watcher is optional on older WeChat versions',()=>{
  assert.doesNotThrow(()=>watchTheme({},()=>{})());
});
