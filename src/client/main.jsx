import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import { connectRuntime } from './runtime/connect.mjs';
import './style.css';

async function start() {
  const { invoke, observe, panel } = await connectRuntime();
  createRoot(document.getElementById('root')).render(<><App invoke={invoke} observe={observe} />{panel}</>);
}

void start();
