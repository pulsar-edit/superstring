#include "addon-data.h"
#include "text-buffer.h"
#include "text-buffer-wrapper.h"
#include "text-buffer-snapshot-wrapper.h"
#include "point-wrapper.h"
#include "range-wrapper.h"
#include "string-conversion.h"

using namespace Napi;

void TextBufferSnapshotWrapper::init(Napi::Env env) {
  auto *data = env.GetInstanceData<AddonData>();

  Napi::Function func = DefineClass(env, "Snapshot", {
    InstanceMethod<&TextBufferSnapshotWrapper::destroy>("destroy"),
    InstanceMethod<&TextBufferSnapshotWrapper::get_text_in_range>("getTextInRange"),
    InstanceMethod<&TextBufferSnapshotWrapper::get_text>("getText"),
    InstanceMethod<&TextBufferSnapshotWrapper::get_extent>("getExtent"),
    InstanceMethod<&TextBufferSnapshotWrapper::line_length_for_row>("lineLengthForRow"),
    InstanceMethod<&TextBufferSnapshotWrapper::is_current>("isCurrent"),
    InstanceMethod<&TextBufferSnapshotWrapper::get_text_from_character_index>("getTextFromCharacterIndex"),
  });

  data->text_buffer_snapshot_wrapper_constructor = Napi::Persistent(func);
}

TextBufferSnapshotWrapper::TextBufferSnapshotWrapper(const CallbackInfo &info) : ObjectWrap<TextBufferSnapshotWrapper>(info) {
  if (info[0].IsObject() && info[1].IsExternal()) {
    auto js_buffer = info[0].As<Object>();
    auto js_wrapper = info[1].As<External<TextBuffer::Snapshot>>();

    js_text_buffer.Reset(js_buffer, 1);
    snapshot = js_wrapper.Data();
  }
}

TextBufferSnapshotWrapper::~TextBufferSnapshotWrapper() {
  if (snapshot) {
    delete snapshot;
  }
}

Value TextBufferSnapshotWrapper::new_instance(Napi::Env env, Object js_buffer, TextBuffer::Snapshot *snapshot) {
  auto *data = env.GetInstanceData<AddonData>();
  auto wrapper = External<TextBuffer::Snapshot>::New(env, snapshot);
  return data->text_buffer_snapshot_wrapper_constructor.New({js_buffer, wrapper});
}

void TextBufferSnapshotWrapper::destroy(const CallbackInfo &info) {
  if (this->snapshot) {
    delete this->snapshot;
    this->snapshot = nullptr;
  }
}

bool TextBufferSnapshotWrapper::check_alive(Napi::Env env) {
  if (snapshot) return true;
  Error::New(env, "Snapshot has been destroyed").ThrowAsJavaScriptException();
  return false;
}

// Clipping (out-of-bounds and reversed ranges) happens inside
// `Layer::text_in_range`, so this behaves like `TextBuffer#getTextInRange`.
Value TextBufferSnapshotWrapper::get_text_in_range(const CallbackInfo &info) {
  auto env = info.Env();
  if (!check_alive(env)) return env.Undefined();
  auto range = RangeWrapper::range_from_js(info[0]);
  if (!range) return env.Undefined();
  return string_conversion::string_to_js(env, snapshot->text_in_range(*range));
}

Value TextBufferSnapshotWrapper::get_text(const CallbackInfo &info) {
  auto env = info.Env();
  if (!check_alive(env)) return env.Undefined();
  return string_conversion::string_to_js(env, snapshot->text());
}

Value TextBufferSnapshotWrapper::get_extent(const CallbackInfo &info) {
  auto env = info.Env();
  if (!check_alive(env)) return env.Undefined();
  return PointWrapper::from_point(env, snapshot->extent());
}

Value TextBufferSnapshotWrapper::get_text_from_character_index(const CallbackInfo &info) {
  auto env = info.Env();
  if (!check_alive(env)) return env.Undefined();
  uint32_t offset, length;
  if (!text_from_character_index_args(info, offset, length)) return env.Undefined();
  return string_conversion::string_to_js(env, snapshot->text_from_offset(offset, length));
}

Value TextBufferSnapshotWrapper::is_current(const CallbackInfo &info) {
  auto env = info.Env();
  if (!check_alive(env)) return env.Undefined();
  return Boolean::New(env, snapshot->is_current());
}

// Matches `TextBuffer#lineLengthForRow`: undefined for a non-number row or
// one past the end.
Value TextBufferSnapshotWrapper::line_length_for_row(const CallbackInfo &info) {
  auto env = info.Env();
  if (!check_alive(env)) return env.Undefined();
  if (info.Length() == 0 || !info[0].IsNumber()) return env.Undefined();
  uint32_t row = info[0].As<Number>().Uint32Value();
  if (row > snapshot->extent().row) return env.Undefined();
  return Number::New(env, snapshot->line_length_for_row(row));
}
