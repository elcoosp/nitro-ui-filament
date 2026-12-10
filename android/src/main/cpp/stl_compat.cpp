// Android NDK r28+ no longer exports std::__ndk1::__hash_memory from
// libc++_shared, but Filament 1.81.1's prebuilt static libs still reference
// it (utils::InternalDebugRegistry's unordered_map<string_view, ...>).
// This TU provides the classic libc++ implementation. Any deterministic
// hash is correct here (it only feeds unordered_map buckets); this matches
// historical libc++ behavior (Murmur2 64-bit, neutral variant).
//
// Android-only: this directory is compiled exclusively into the Android
// module library (see the nitrogen-generated autolinking globs).

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace std {
namespace __ndk1 {

unsigned long __hash_memory(void const* bytes, unsigned long length) {
  const uint64_t m = 0xc6a4a7935bd1e995ULL;
  const int r = 47;
  uint64_t h = 0x8445d61a4e774912ULL ^ (static_cast<uint64_t>(length) * m);

  const unsigned char* data = static_cast<const unsigned char*>(bytes);
  const unsigned char* end = data + (length & ~static_cast<unsigned long>(7));
  while (data != end) {
    uint64_t k = 0;
    std::memcpy(&k, data, sizeof(k));
    data += sizeof(k);
    k *= m;
    k ^= k >> r;
    k *= m;
    h ^= k;
    h *= m;
  }

  const size_t tail = static_cast<size_t>(length & 7);
  for (size_t i = 0; i < tail; ++i) {
    h ^= static_cast<uint64_t>(data[i]) << (8 * i);
  }
  if (tail != 0) {
    h *= m;
  }

  h ^= h >> r;
  h *= m;
  h ^= h >> r;
  return static_cast<unsigned long>(h);
}

} // namespace __ndk1
} // namespace std
