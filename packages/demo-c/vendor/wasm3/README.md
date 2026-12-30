# wasm3

The WebAssembly interpreter the game runs skins with, copied from
[github.com/wasm3/wasm3](https://github.com/wasm3/wasm3) at commit
`28ecb9af6d2040e474a70f7cb7f43666740141fb`. It is under the MIT licence, in [`LICENSE`](LICENSE).

The files are unchanged, from the `source/` directory there:

```
m3_atomic.h        m3_core.c          m3_exec.h          m3_module.c
m3_bind.c          m3_core.h          m3_function.c      m3_parse.c
m3_bind.h          m3_deterministic.h m3_function.h      m3_validate.c
m3_code.c          m3_env.c           m3_host.h          m3_validate.h
m3_code.h          m3_env.h           m3_host_posix.h    wasm3.h
m3_compile.c       m3_exception.h     m3_info.c          wasm3_defs.h
m3_compile.h       m3_exec_atomic.h   m3_info.h
m3_config.h        m3_exec_defs.h     m3_math_utils.h
m3_config_platforms.h
```

WASI, the tracer and the snapshots are left out, and so is what the game does not link against.
