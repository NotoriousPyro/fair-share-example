/* The rear camera, room reflections and the Ultra scene probe have
 * separate render budgets. */
RC.graphicsQuality.onChange(function (detail) {
  RC.models.cockpit.setMirrorQuality(detail.mirrors);
  RC.models.interiors.setReflectionQuality(detail.reflections);
  if (RC.ultraReflections) RC.ultraReflections.setQuality(detail);
});
