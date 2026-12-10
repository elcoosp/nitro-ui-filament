# Filament linkage for the NitroFilament Android module.
# Included (OPTIONAL) by the app's generated modules.cmake after the
# NitroFilament target is declared. Downloads the pinned Filament
# android-native release once into the CMake build dir (cached afterwards),
# then links the per-ABI static libs.

set(NITROFILAMENT_VERSION "1.81.1")
set(NITROFILAMENT_URL "https://github.com/google/filament/releases/download/v${NITROFILAMENT_VERSION}/filament-v${NITROFILAMENT_VERSION}-android-native.tgz")
set(NITROFILAMENT_DIST "${CMAKE_BINARY_DIR}/nitrofilament-android")
set(NITROFILAMENT_TGZ "${NITROFILAMENT_DIST}.tgz")

if(NOT EXISTS "${NITROFILAMENT_DIST}/filament/include/filament/Engine.h")
  message(STATUS "[NitroFilament] downloading Filament ${NITROFILAMENT_VERSION} ...")
  file(DOWNLOAD "${NITROFILAMENT_URL}" "${NITROFILAMENT_TGZ}" SHOW_PROGRESS)
  file(MAKE_DIRECTORY "${NITROFILAMENT_DIST}")
  execute_process(
    COMMAND "${CMAKE_COMMAND}" -E tar xzf "${NITROFILAMENT_TGZ}"
    WORKING_DIRECTORY "${NITROFILAMENT_DIST}"
    RESULT_VARIABLE NITROFILAMENT_UNTAR_RESULT
  )
  if(NOT NITROFILAMENT_UNTAR_RESULT EQUAL 0)
    message(FATAL_ERROR "[NitroFilament] failed to extract ${NITROFILAMENT_TGZ}")
  endif()
endif()

target_include_directories(NitroFilament PRIVATE
  "${NITROFILAMENT_DIST}/filament/include"
  "${CMAKE_CURRENT_LIST_DIR}/../cpp/include"
)

# The nitrogen GLOB only covers cpp/*.cpp (no recursion): compile the
# prebuilt material packages explicitly.
file(GLOB NITROFILAMENT_MATERIALS "${CMAKE_CURRENT_LIST_DIR}/../cpp/materials/*.cpp")
if(NOT NITROFILAMENT_MATERIALS)
  message(FATAL_ERROR "[NitroFilament] no material packages under cpp/materials (run scripts/fetch-filament.sh context or check the published files)")
endif()
target_sources(NitroFilament PRIVATE ${NITROFILAMENT_MATERIALS})

file(GLOB NITROFILAMENT_LIBS "${NITROFILAMENT_DIST}/filament/lib/${ANDROID_ABI}/*.a")
if(NOT NITROFILAMENT_LIBS)
  message(FATAL_ERROR "[NitroFilament] no Filament libs for ABI ${ANDROID_ABI} under ${NITROFILAMENT_DIST}/filament/lib")
endif()

# NOTE: plain signature (no PRIVATE keyword) — the nitrogen-generated
# autolinking file already used the plain signature for this target.
target_link_libraries(NitroFilament
  ${NITROFILAMENT_LIBS}
  android
  log
  EGL
  GLESv3
)

# Our JNI entry points are referenced only from Kotlin (dynamic lookup),
# so the static archive members would otherwise be dropped from the final
# .so. Force their inclusion like Hermes does. Keyword signature matches
# the generated modules.cmake usage for this target.
if(TARGET NitroUIRuntime)
  target_link_libraries(NitroUIRuntime PRIVATE
    -Wl,--whole-archive NitroFilament -Wl,--no-whole-archive)
endif()
