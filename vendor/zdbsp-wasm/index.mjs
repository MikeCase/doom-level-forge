// src/index.ts
var wasmModule = null;
var initPromise = null;
var OptionId = {
  BUILD_GL_NODES: 0,
  CONFORM_NODES: 1,
  GL_ONLY: 2,
  EXTENDED: 3,
  COMPRESS: 4,
  COMPRESS_NORMAL_ONLY: 5,
  GL_V5: 6,
  EMPTY_BLOCKMAP: 7,
  REJECT_MODE: 8,
  MAX_SEGS: 9,
  SPLIT_COST: 10,
  DIAGONAL_COST: 11,
  CHECK_POLYOBJS: 12,
  NO_PRUNE: 13
};
var RejectMode = {
  dont_touch: 0,
  create_zeroes: 1,
  empty: 2
};
async function initZDBSP() {
  if (wasmModule) return;
  if (initPromise) {
    await initPromise;
    return;
  }
  initPromise = (async () => {
    try {
      const createModule = await import("./zdbsp-7KKGSFLP.mjs");
      wasmModule = await createModule.default();
      wasmModule._zdbsp_init();
    } catch (e) {
      initPromise = null;
      throw new Error(`Failed to initialize ZDBSP WASM: ${e}`);
    }
  })();
  await initPromise;
}
function isInitialized() {
  return wasmModule !== null;
}
async function buildNodes(wadData, options = {}) {
  if (!wasmModule) {
    await initZDBSP();
  }
  const module = wasmModule;
  const startTime = performance.now();
  try {
    module._zdbsp_init();
    if (options.buildGLNodes !== void 0) {
      module._zdbsp_set_option(OptionId.BUILD_GL_NODES, options.buildGLNodes ? 1 : 0);
    }
    if (options.conformNodes !== void 0) {
      module._zdbsp_set_option(OptionId.CONFORM_NODES, options.conformNodes ? 1 : 0);
    }
    if (options.glOnly !== void 0) {
      module._zdbsp_set_option(OptionId.GL_ONLY, options.glOnly ? 1 : 0);
    }
    if (options.extended !== void 0) {
      module._zdbsp_set_option(OptionId.EXTENDED, options.extended ? 1 : 0);
    }
    if (options.compress !== void 0) {
      module._zdbsp_set_option(OptionId.COMPRESS, options.compress ? 1 : 0);
    }
    if (options.compressNormalOnly !== void 0) {
      module._zdbsp_set_option(OptionId.COMPRESS_NORMAL_ONLY, options.compressNormalOnly ? 1 : 0);
    }
    if (options.glV5 !== void 0) {
      module._zdbsp_set_option(OptionId.GL_V5, options.glV5 ? 1 : 0);
    }
    if (options.emptyBlockmap !== void 0) {
      module._zdbsp_set_option(OptionId.EMPTY_BLOCKMAP, options.emptyBlockmap ? 1 : 0);
    }
    if (options.rejectMode !== void 0) {
      module._zdbsp_set_option(OptionId.REJECT_MODE, RejectMode[options.rejectMode]);
    }
    if (options.maxSegs !== void 0) {
      module._zdbsp_set_option(OptionId.MAX_SEGS, options.maxSegs);
    }
    if (options.splitCost !== void 0) {
      module._zdbsp_set_option(OptionId.SPLIT_COST, options.splitCost);
    }
    if (options.diagonalCost !== void 0) {
      module._zdbsp_set_option(OptionId.DIAGONAL_COST, options.diagonalCost);
    }
    if (options.checkPolyobjs !== void 0) {
      module._zdbsp_set_option(OptionId.CHECK_POLYOBJS, options.checkPolyobjs ? 1 : 0);
    }
    if (options.noPrune !== void 0) {
      module._zdbsp_set_option(OptionId.NO_PRUNE, options.noPrune ? 1 : 0);
    }
    if (options.mapName) {
      const mapNamePtr = module._malloc(options.mapName.length + 1);
      module.stringToUTF8(options.mapName, mapNamePtr, options.mapName.length + 1);
      module._zdbsp_set_map_name(mapNamePtr);
      module._free(mapNamePtr);
    } else {
      module._zdbsp_set_map_name(0);
    }
    const inputPtr = module._malloc(wadData.length);
    module.HEAPU8.set(wadData, inputPtr);
    const result = module._zdbsp_build(inputPtr, wadData.length);
    module._free(inputPtr);
    if (result !== 0) {
      const errorPtr = module._zdbsp_get_error();
      const errorMsg = errorPtr ? module.UTF8ToString(errorPtr) : "Unknown error";
      return {
        success: false,
        error: errorMsg
      };
    }
    const outputPtr = module._zdbsp_get_output_ptr();
    const outputSize = module._zdbsp_get_output_size();
    if (outputPtr === 0 || outputSize === 0) {
      return {
        success: false,
        error: "No output generated"
      };
    }
    const outputData = new Uint8Array(outputSize);
    outputData.set(module.HEAPU8.subarray(outputPtr, outputPtr + outputSize));
    module._zdbsp_free_output();
    const endTime = performance.now();
    return {
      success: true,
      data: outputData,
      stats: {
        nodes: module._zdbsp_get_num_nodes(),
        segs: module._zdbsp_get_num_segs(),
        subsectors: module._zdbsp_get_num_subsectors(),
        timeMs: endTime - startTime
      }
    };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : String(e)
    };
  }
}
async function buildNodesForZDoom(wadData, mapName) {
  return buildNodes(wadData, {
    buildGLNodes: true,
    extended: true,
    compress: false,
    rejectMode: "dont_touch",
    mapName
  });
}
async function buildNodesVanilla(wadData, mapName) {
  return buildNodes(wadData, {
    buildGLNodes: false,
    extended: false,
    compress: false,
    rejectMode: "create_zeroes",
    mapName
  });
}
export {
  buildNodes,
  buildNodesForZDoom,
  buildNodesVanilla,
  initZDBSP,
  isInitialized
};
