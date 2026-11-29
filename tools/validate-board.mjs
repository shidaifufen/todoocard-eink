import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {parsePack} from '../miniprogram/shared/layout-pack.js';
const require=createRequire(import.meta.url);
const {resolveBoard}=require('./lib/board-engine.cjs');
const input=JSON.parse(await readFile(process.argv[2],'utf8'));
const pack=input.boardVersion===1?(await resolveBoard(input,{},async()=>({}))).pack:input;
parsePack(JSON.stringify(pack));
console.log(JSON.stringify(pack));
