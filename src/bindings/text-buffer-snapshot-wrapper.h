#ifndef SUPERSTRING_TEXT_BUFFER_SNAPSHOT_WRAPPER_H
#define SUPERSTRING_TEXT_BUFFER_SNAPSHOT_WRAPPER_H

#include <string>

#include "napi.h"
#include "text-buffer.h"

// This header can be included by other native node modules, allowing them
// to access the content of a TextBuffer::Snapshot without having to call
// any superstring APIs.

class TextBufferSnapshotWrapper : public Napi::ObjectWrap<TextBufferSnapshotWrapper> {
public:
  static void init(Napi::Env env);

  static Napi::Value new_instance(Napi::Env, Napi::Object, TextBuffer::Snapshot *);

  // Computed on first use; nothing in superstring reads it, and computing it
  // costs time proportional to the number of pending layers.
  inline const std::vector<std::pair<const char16_t *, uint32_t>> *slices() {
    if (snapshot && !slices_computed_) {
      slices_ = snapshot->primitive_chunks();
      slices_computed_ = true;
    }
    return &slices_;
  }

  explicit TextBufferSnapshotWrapper(const Napi::CallbackInfo &info);
  ~TextBufferSnapshotWrapper();

private:
  void destroy(const Napi::CallbackInfo &info);
  Napi::Value get_text_in_range(const Napi::CallbackInfo &info);
  Napi::Value get_text(const Napi::CallbackInfo &info);
  Napi::Value get_extent(const Napi::CallbackInfo &info);
  Napi::Value line_length_for_row(const Napi::CallbackInfo &info);
  Napi::Value is_current(const Napi::CallbackInfo &info);
  Napi::Value get_text_from_character_index(const Napi::CallbackInfo &info);
  bool check_alive(Napi::Env env);

  Napi::ObjectReference js_text_buffer;
  TextBuffer::Snapshot *snapshot = nullptr;
  std::vector<std::pair<const char16_t *, uint32_t>> slices_;
  bool slices_computed_ = false;
};

#endif // SUPERSTRING_TEXT_BUFFER_SNAPSHOT_WRAPPER_H
