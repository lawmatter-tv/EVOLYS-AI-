/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-aeb6ecaf'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "bc3b81613104c050af31699e53a194fe"
  }, {
    "url": "pwa-512x512.png",
    "revision": "4a02e107bcf07996925c079aead96122"
  }, {
    "url": "pwa-192x192.png",
    "revision": "fc6f78f31c3016099d08caf53709ccaf"
  }, {
    "url": "index.html",
    "revision": "6f973bd3931744712aec93e2e5efacc9"
  }, {
    "url": "favicon.png",
    "revision": "65a54a6f13489b3b3050a6ac60de1c4b"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "8396bbb7c1aef24c3f515c5d13d12000"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-BuPhatiI.js",
    "revision": null
  }, {
    "url": "assets/web-BdaYAq0Z.js",
    "revision": null
  }, {
    "url": "assets/purify.es-BQJV6A36.js",
    "revision": null
  }, {
    "url": "assets/index.es-Ds7zxOjU.js",
    "revision": null
  }, {
    "url": "assets/index-ry5k-C5K.js",
    "revision": null
  }, {
    "url": "assets/index-B7tr8MAn.css",
    "revision": null
  }, {
    "url": "assets/html2canvas-wmd8izh7.js",
    "revision": null
  }, {
    "url": "assets/aistudio/image_c578fb16.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_b8dfcfd8.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_a00b8ee0.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_93a1813e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_74900d68.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_52e4739f.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_5193cd3d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_3a5d67f5.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_1e243fd3.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_19d74c9a.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_1850d660.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_0b5692c4.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_02134825.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "8396bbb7c1aef24c3f515c5d13d12000"
  }, {
    "url": "favicon.png",
    "revision": "65a54a6f13489b3b3050a6ac60de1c4b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "fc6f78f31c3016099d08caf53709ccaf"
  }, {
    "url": "pwa-512x512.png",
    "revision": "4a02e107bcf07996925c079aead96122"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "bc3b81613104c050af31699e53a194fe"
  }, {
    "url": "manifest.webmanifest",
    "revision": "53a6b5771310aaeeb03ba6af647d3078"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^\/api\/.*/, new workbox.NetworkOnly(), 'GET');

}));
