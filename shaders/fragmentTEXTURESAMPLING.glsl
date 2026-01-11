#version 300 es
precision highp float;

out vec4 fragColor;

uniform sampler2D previousFrame;

uniform sampler2D hdriSkybox;

uniform sampler2D objectsTexture;
uniform vec2 resolution;
uniform float objectsCount;

uniform vec2 cameraAngles;

uniform float raysPerPixel;
uniform float maxDistance;
uniform float maxReflections;
uniform float skyEmission;

uniform int frameCount;

const float MAX_OBJECTS = 100.0;
const float OBJECT_SIZE = 5.0;

struct Object {
  vec4 value1;
  vec4 value2;
  vec4 value3;
  vec4 value4;
  vec4 value5;
};

Object readObjectInTexture(float i) {
  Object object;
  float v = (i + 0.5) / objectsCount;
  object.value1 = texture(objectsTexture, vec2(0.5 / OBJECT_SIZE, v));
  object.value2 = texture(objectsTexture, vec2(1.5 / OBJECT_SIZE, v));
  object.value3 = texture(objectsTexture, vec2(2.5 / OBJECT_SIZE, v));
  object.value4 = texture(objectsTexture, vec2(3.5 / OBJECT_SIZE, v));
  object.value5 = texture(objectsTexture, vec2(4.5 / OBJECT_SIZE, v));
  return object;
}

struct Ray {
  vec3 origin;
  vec3 direction;
};

Ray createRay(vec3 origin, vec3 direction) {
  Ray ray;
  ray.origin = origin;
  ray.direction = direction;
  return ray;
}

struct Material {
  float smoothness;
  vec3 color;
  vec3 emissionColor;
  float emission;
  vec3 specularColor;
  float specularProbability;
};

Material createMaterial(float smoothness, vec3 color, vec3 emissionColor, float emission, vec3 specularColor, float specularProbability) {
  Material material;
  material.smoothness = smoothness;
  material.color = color;
  material.emissionColor = emissionColor;
  material.emission = emission;
  material.specularColor = specularColor;
  material.specularProbability = specularProbability;
  return material;
}

struct RayHit {
  float distance;
  vec3 normal;
  Material material;
};

RayHit createRayHit(float distance, vec3 normal, Material material) {
  RayHit hit;
  hit.distance = distance;
  hit.normal = normal;
  hit.material = material;
  return hit;
}

RayHit noHit() {
  RayHit hit;
  hit.distance = maxDistance;
  return hit;
}

uint pcg_hash(uint inp)
{
    uint state = inp * 747796405u + 2891336453u;
    uint word  = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

uint randomState;
float rand() {
  randomState = pcg_hash(randomState);
  return float(randomState) / 4294967296.0;
}

float randNormal() {
  float theta = 2.0 * 3.14169265 * rand();
  float rho = sqrt(-2.0 * log(rand()));
  return rho * cos(theta);
}

vec3 randomUnitVector() {
  vec3 v = vec3(randNormal(), randNormal(), randNormal());
  return normalize(v);
}

// vec3 randomUnitVector() {
//   vec3 v;
//   float d = 2.0;
//   while (d > 1.0) {
//     v = vec3(rand(), rand(), rand());
//     d = length(v);
//   }
//   return v / d;
// }

vec3 randomVectorInHemisphere(vec3 direction) {
  vec3 v = randomUnitVector();
  if (dot(direction, v) >= 0.0) return v;
  return -v;
}

RayHit raySphereIntersection(Ray ray, vec3 center, float radius, Material material) {
  float a = dot(ray.direction, ray.direction);
  vec3 originMinusCenter = ray.origin - center;
  float b = 2.0 * dot(ray.direction, originMinusCenter);
  float c = dot(originMinusCenter, originMinusCenter) - radius * radius;

  float delta = b * b - 4.0 * a * c;

  if (delta < 0.0) return noHit();

  float sqrtdelta = sqrt(delta);

  float t1 = (-b - sqrtdelta) / (2.0 * a);
  float t2 = (-b + sqrtdelta) / (2.0 * a);

  float t;
  if (t1 <= 0.0 && t2 <= 0.0) return noHit();
  if (t1 <= 0.0) t = t2;
  else if (t2 <= 0.0) t = t1;
  else t = min(t1, t2);

  vec3 normal = ray.origin + ray.direction * t - center;
  normal /= radius;

  return createRayHit(t, normal, material);
}

RayHit rayPlaneIntersection(Ray ray, vec3 normal, float offset, Material material) {
  float denom = dot(normal, ray.direction);
  if (denom == 0.0) return noHit();

  float t = - dot(normal, ray.origin - normal * offset) / denom;

  if (t < 0.0) return noHit();

  return createRayHit(t, normal, material);
}

vec3 sampleSky(vec3 direction) {
  float u = atan(direction.z, direction.x) / (2.0 * 3.14159265) + 0.5;
  float v = 1.0 - (asin(direction.y) / 3.14159265 + 0.5);

  vec3 color = texture(hdriSkybox, vec2(u, v)).rgb;
  color = pow(color, vec3(2.2));
  color = min(color, vec3(50.0));

  return color;
}

bool isType(float value, float type) {
  return abs(type - value) < 0.01;
}

RayHit closestIntersection(Ray ray) {
  RayHit closestHit = noHit();

  for (float i = 0.0; i < MAX_OBJECTS; i += 1.0) {
    if (i >= objectsCount) break;

    Object object = readObjectInTexture(i);
    Material material = createMaterial(object.value1.y, object.value3.xyz, object.value4.xyz, object.value4.w, object.value5.rgb, object.value5.w);

    RayHit currentHit = noHit();
    if (isType(object.value1.x, 0.0)) {
      Object sphere = object;

      vec3 pos = sphere.value2.xyz;
      float radius = sphere.value2.w;

      currentHit = raySphereIntersection(ray, pos, radius, material);
    }
    else if (isType(object.value1.x, 1.0)) {
      Object plane = object;

      vec3 normal = plane.value2.xyz;
      float offset = plane.value2.w;

      currentHit = rayPlaneIntersection(ray, normal, offset, material);
    }
    
    if (currentHit.distance < closestHit.distance) closestHit = currentHit;
  }

  return closestHit;
}

vec3 traceRay(Ray ray) {
  vec3 incomingLight = vec3(0.0);
  vec3 rayColor = vec3(1.0);

  RayHit firstHit;

  for (int i = 0; i < int(maxReflections); i++) {
    RayHit hit = closestIntersection(ray);
    if (i == 0) firstHit = hit;
    if (hit.distance == maxDistance) {
      vec3 emittedLight = sampleSky(ray.direction) * skyEmission;
      incomingLight += emittedLight * rayColor;

      break;
    }
    ray.origin = ray.origin + ray.direction * hit.distance + hit.normal * 0.0001;
    vec3 diffuseDirection = normalize(hit.normal + randomUnitVector());
    vec3 specularDirection = reflect(ray.direction, hit.normal);
    float isSpecular = hit.material.specularProbability >= rand() ? 1.0 : 0.0;
    ray.direction = mix(diffuseDirection, specularDirection, hit.material.smoothness * isSpecular);

    vec3 emittedLight = hit.material.emissionColor * hit.material.emission;
    incomingLight += emittedLight * rayColor;
    rayColor *= mix(hit.material.color, hit.material.specularColor, isSpecular);
  }

  return incomingLight;
}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;

  vec3 worldPos = vec3((uv*2.0 - 1.0).xy / 2.0, 1.0);
  worldPos.x *= resolution.x / resolution.y;

  mat3 rotY = mat3(
    cos(cameraAngles.x), 0.0, -sin(cameraAngles.x),
    0.0,      1.0, 0.0,
    sin(cameraAngles.x), 0.0, cos(cameraAngles.x)
  );

  mat3 rotX = mat3(
    1.0, 0.0,       0.0,
    0.0, cos(cameraAngles.y), sin(cameraAngles.y),
    0.0, -sin(cameraAngles.y), cos(cameraAngles.y)
  );

  worldPos = rotY * rotX * worldPos;

  randomState = pcg_hash(uint(gl_FragCoord.x) + uint(gl_FragCoord.y) * 4096u + pcg_hash(uint(frameCount)));

  vec3 direction = normalize(worldPos);
  direction += randomUnitVector() / 2000.0;

  Ray cameraRay = createRay(vec3(0.0, 1.0, 0.0), direction);

  vec3 color = vec3(0.0);
  for (int i = 0; i < 100; i++) {
    if (i >= int(raysPerPixel)) break;
    color += traceRay(cameraRay) / float(raysPerPixel);
  }

  vec3 prev = pow(texture(previousFrame, uv).rgb, vec3(2.2));

  float frame = float(frameCount);
  vec3 accum = (prev * frame + color) / (frame + 1.0);

  fragColor = vec4(pow(accum, vec3(1.0 / 2.2)), 1.0);
}