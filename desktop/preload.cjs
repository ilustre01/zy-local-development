"use strict";

const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld(
  "zyDesktop",
  Object.freeze({
    platform: process.platform,
    electronVersion: process.versions.electron,
  }),
);
