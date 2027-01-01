// Interface definitions of ros_gz_interfaces (Lyrical), and what gzserver needs of simulation_interfaces, word for word. Apache 2.0, see vendor/LICENSES.txt.
export const GZ_DEFS = `
== ros_gz_interfaces/msg/AirSpeed
# A message for AirSpeed readings.

# Optional header data.
std_msgs/Header header

# Differential pressure data, in hectopascals (hPa), matching gz.msgs.AirSpeed.
float64 diff_pressure

# Temperature data, in kelvin.
float64 temperature
== ros_gz_interfaces/msg/Altimeter
# A message for Altimeter readings.

# Optional header data.
std_msgs/Header header

# Vertical position data, in meters.
float64 vertical_position

# Vertical velocity data, in meters/second.
float64 vertical_velocity

# Vertical reference.
float64 vertical_reference
== ros_gz_interfaces/msg/Contact
ros_gz_interfaces/Entity collision1        # Contact collision1
ros_gz_interfaces/Entity collision2        # Contact collision2
geometry_msgs/Vector3[] positions           # List of contact position
geometry_msgs/Vector3[] normals             # List of contact normals
float64[] depths                            # List of penetration depths
ros_gz_interfaces/JointWrench[] wrenches   # List of joint wrenches including forces/torques
== ros_gz_interfaces/msg/Contacts
std_msgs/Header header                  # Time stamp
ros_gz_interfaces/Contact[] contacts   # List of contacts
== ros_gz_interfaces/msg/Dataframe
# Message containing some payload as well as sender and destination
# Intended for use with the comms system in Gazebo
std_msgs/Header header                  # Time stamp
string src_address                      # Address of the sender
string dst_address                      # Address of the destination
uint8[] data                            # Payload
float64 rssi                            # Received Signal Strength Indicator
== ros_gz_interfaces/msg/Entity
# Entity type: constant definition
uint8 NONE      = 0
uint8 LIGHT     = 1
uint8 MODEL     = 2
uint8 LINK      = 3
uint8 VISUAL    = 4
uint8 COLLISION = 5
uint8 SENSOR    = 6
uint8 JOINT     = 7

uint64 id      # Entity unique identifier across all types. Defaults to 0
string name    # Entity name, which is not guaranteed to be unique.
uint8 type     # Entity type.
== ros_gz_interfaces/msg/EntityFactory
string name                             # New name for the entity, overrides the name on the SDF
bool allow_renaming false               # Whether the server is allowed to rename the entity in case of
                                        # overlap with existing entities.

# Only one method is supported at a time (sdf,sdf_filename,clone_name)
string sdf                              # SDF description in string format
string sdf_filename                     # Full path to SDF file.
string clone_name                       # Name of entity to clone

geometry_msgs/Pose pose                 # Pose where the entity will be spawned in the world.
string relative_to "world"              # Pose is defined relative to the frame of this entity.
== ros_gz_interfaces/msg/EntityWrench
std_msgs/Header header            # Time stamp
ros_gz_interfaces/Entity entity   # Entity
geometry_msgs/Wrench wrench       # Wrench to be applied to entity
== ros_gz_interfaces/msg/Float32Array
float32[] data
== ros_gz_interfaces/msg/GuiCamera
# Message for a GUI Camera.

# Optional header data.
std_msgs/Header header

string name
string view_controller
geometry_msgs/Pose pose
TrackVisual track

# Type of projection: "perspective" or "orthographic".
string projection_type
== ros_gz_interfaces/msg/JointWrench
std_msgs/Header header                  # Time stamp
std_msgs/String body_1_name             # Body 1 name string
std_msgs/UInt32 body_1_id               # Body 1 id
std_msgs/String body_2_name             # Body 2 name string
std_msgs/UInt32 body_2_id               # Body 2 id

geometry_msgs/Wrench body_1_wrench      # Body 1 wrench
geometry_msgs/Wrench body_2_wrench      # Body 2 wrench
== ros_gz_interfaces/msg/Light
std_msgs/Header header            # Optional header data

string name                       # Light name

# Light type: constant definition
uint8 POINT       = 0
uint8 SPOT        = 1
uint8 DIRECTIONAL = 2

uint8 type                        # Light type (from constant definitions)

geometry_msgs/Pose pose           # Light pose
std_msgs/ColorRGBA diffuse        # Light diffuse emission
std_msgs/ColorRGBA specular       # Light specular emission
float32 attenuation_constant      # Constant variable in attenuation formula
float32 attenuation_linear        # Linear variable in attenuation formula
float32 attenuation_quadratic     # Quadratic variable in attenuation formula
geometry_msgs/Vector3 direction   # Light direction
float32 range                     # Light range
bool cast_shadows                 # Enable/disable shadow casting
float32 spot_inner_angle          # Spotlight inner cone angle
float32 spot_outer_angle          # Spotlight outer cone angle
float32 spot_falloff              # Falloff between inner and outer cone

uint32 id                         # Unique id of the light

uint32 parent_id                  # Unique id of the light's parent

float32 intensity                 # Light intensity
== ros_gz_interfaces/msg/LogPlaybackStatistics
 # optional header data
std_msgs/Header header

# log start time
builtin_interfaces/Time start_time

# log end time
builtin_interfaces/Time end_time
== ros_gz_interfaces/msg/LogicalCameraImage
# Optional header data.
std_msgs/Header header

# Logical camera pose
geometry_msgs/Pose pose

# Detected models
LogicalCameraImageModel[] model
== ros_gz_interfaces/msg/LogicalCameraImageModel
string name
geometry_msgs/Pose pose
== ros_gz_interfaces/msg/MaterialColor
# Entities that match to apply material color: constant definition
uint8 FIRST     = 0
uint8 ALL       = 1

std_msgs/Header header            # Optional header data
ros_gz_interfaces/Entity entity   # Entity to change material color
std_msgs/ColorRGBA ambient        # Ambient color
std_msgs/ColorRGBA diffuse        # Diffuse color
std_msgs/ColorRGBA specular       # Specular color
std_msgs/ColorRGBA emissive       # Emissive color
float64 shininess                 # Specular exponent
uint8 entity_match                # Entities that match to apply material color
== ros_gz_interfaces/msg/ParamVec
# A message for a vector of parameters data.

# Optional header data.
std_msgs/Header header

# A set of name, value pairs
rcl_interfaces/Parameter[] params
== ros_gz_interfaces/msg/SensorNoise
# A message for specifying sensor noise.

# Noise type
uint8 NONE               = 0
uint8 GAUSSIAN           = 2
uint8 GAUSSIAN_QUANTIZED = 3

# Optional header data.
std_msgs/Header header

# The type of noise
uint8 type

# Noise mean
# Used by GAUSSIAN and GAUSSIAN_QUANTIZED
float64 mean

# Noise standard deviation
# Used by GAUSSIAN and GAUSSIAN_QUANTIZED
float64 stddev

# Noise mean bias
# Used by GAUSSIAN and GAUSSIAN_QUANTIZED
float64 bias_mean

# Noise standard deviation bias
float64 bias_stddev

# Noise precision
# Used by GAUSSIAN_QUANTIZED
float64 precision

# For type "gaussian*", the standard deviation of the noise used to
# drive a process to model slow variations in a sensor bias.
float64 dynamic_bias_stddev

# For type "gaussian*", the correlation time in seconds of the
# noise used to drive a process to model slow variations in a sensor bias.
# A typical value, when used, would be on the order of
# 3600 seconds (1 hour).
float64 dynamic_bias_correlation_time
== ros_gz_interfaces/msg/StringVec
# A message for a vector of string data.

# Optional header data.
std_msgs/Header header

# The vector of strings.
string[] data
== ros_gz_interfaces/msg/TrackVisual
# Message for a tracking a rendering::Visual with a rendering::Camera.

# Optional header data.
std_msgs/Header header

# Name of the visual to track.
string name

# Id of the visual to track.
uint32 id

# True to have the tracking camera inherit the orientation of
# the tracked visual.
bool inherit_orientation

# Minimum follow distance.
float64 min_dist

# Maximum follow distance.
float64 max_dist

# If set to true, the position of the camera is fixed.
bool is_static

# If set to true, the position of the camera is relative to the.
# model reference frame.
bool use_model_frame

# Position of the camera.
geometry_msgs/Vector3 xyz

# If set to true, the camera inherits the yaw rotation of the model.
bool inherit_yaw
== ros_gz_interfaces/msg/VideoRecord
# A message that allows for control of video recording functions.

# Optional header data.
std_msgs/Header header

# True to start video recording.
bool start

# True to stop video recording.
bool stop

# Video encoding format, e.g. "mp4", "ogv".
string format

# filename of the recorded video.
string save_filename
== ros_gz_interfaces/msg/WorldControl
bool pause                                  # Paused state.
bool step                                   #
uint32 multi_step 0                         # Paused after stepping multi_step.
ros_gz_interfaces/WorldReset reset         #
uint32 seed                                 #
builtin_interfaces/Time run_to_sim_time     # A simulation time in the future to run to and
                                            # then pause.
== ros_gz_interfaces/msg/WorldReset
bool all false            # Reset time and model
bool time_only false      # Reset time only
bool model_only false     # Reset model only
== ros_gz_interfaces/msg/WorldStatistics
# optional header data
std_msgs/Header header

# Current simulation time
builtin_interfaces/Time sim_time

# Total time spent paused
builtin_interfaces/Time pause_time

# Current real time
builtin_interfaces/Time real_time

# Whether currently paused
bool paused

# Current iteration count
uint64 iterations

# Total number of models in the world
int32 model_count

# Statistics for log playback
LogPlaybackStatistics log_playback_statistics

# This factor expresses how much real time elapses with each step
# of simulation time.
float64 real_time_factor

# Iteration step size. It's zero when paused.
builtin_interfaces/Time step_size

# True if the simulator is stepping, as opposed to running. This
# field can be ignored if the paused field is true.
bool stepping
== ros_gz_interfaces/srv/ControlWorld
ros_gz_interfaces/WorldControl world_control  # Message to Control world in Gazebo Sim
---
bool success                                   # Return true if control is successful.
== ros_gz_interfaces/srv/DeleteEntity
ros_gz_interfaces/Entity entity  # Gazebo Sim entity to be deleted.
---
bool success                      # Return true if deletion is successful.
== ros_gz_interfaces/srv/SetEntityPose
ros_gz_interfaces/Entity entity    # Gazebo Sim entity.
geometry_msgs/Pose pose             # Pose of entity.
---
bool success                        # Return true if set successfully.
== ros_gz_interfaces/srv/SpawnEntity
ros_gz_interfaces/EntityFactory entity_factory  # Message to create a new entity
---
bool success                                     # Return true if spawned successfully.
== simulation_interfaces/srv/SpawnEntity
# Spawn an entity (a robot, other object) by name or URI
# This interface is deprecated in favour of SpawnEntities.srv
# Support for this interface is indicated through the SPAWNING value in GetSimulationFeatures.

string name                             # A name to give to the spawned entity.
                                        # If empty, the name field in the URI file or resource_string will be used,
                                        # if supported and not empty (e.g. "name" field in SDFormat, URDF).
                                        # If the name is still empty or not unique (as determined by the simulator),
                                        # the service returns a generated name in the entity_name response field if the
                                        # allow_renaming field is set to true. Otherwise, the service call fails and an
                                        # error is returned.
bool allow_renaming                     # Determines whether the spawning succeeds with a non-unique name.
                                        # If it is set to true, the user should always check entity_name response field
                                        # and use it for any further interactions.

Resource entity_resource                # Resource such as SDFormat, URDF, USD or MJCF file, a native prefab, etc.
                                        # Valid URIs can be determined by calling GetSpawnables first. 
                                        # Check simulator format support via the spawn_formats field in GetSimulatorFeatures.
                                        # Using resource_string is supported if GetSimulatorFeatures includes
                                        # the SPAWNING_RESOURCE_STRING feature.

string entity_namespace                 # Spawn the entity with all its interfaces under this namespace.
geometry_msgs/PoseStamped initial_pose  # Initial entity pose.
                                        # The header contains a reference frame, which defaults to global "world" frame.
                                        # This frame must be known to the simulator, e.g. of an object spawned earlier.
                                        # The timestamp field in the header is ignored.

---

# Additional result.result_code values for this service. Check result.error_message for further details.
uint8 NAME_NOT_UNIQUE       = 101       # Given name is already taken by entity and allow_renaming is false.
uint8 NAME_INVALID          = 102       # Given name is invalid in the simulator (e.g. does not meet naming
                                        # requirements such as allowed characters). This is also returned if name is
                                        # empty and allow_renaming is false.
uint8 UNSUPPORTED_FORMAT    = 103       # Format for uri or resource string is unsupported. Check supported formats
                                        # through GetSimulatorFeatures service, in spawn_formats field.
uint8 NO_RESOURCE           = 104       # Both uri and resource string are empty.
uint8 NAMESPACE_INVALID     = 105       # Namespace does not meet namespace naming standards.
uint8 RESOURCE_PARSE_ERROR  = 106       # Resource file or string failed to parse.
uint8 MISSING_ASSETS        = 107       # At least one of resource assets (such as meshes) was not found.
uint8 UNSUPPORTED_ASSETS    = 108       # At least one of resource assets (such as meshes) is not supported.
uint8 INVALID_POSE          = 109       # initial_pose is invalid, such as when the quaternion is invalid or position
                                        # exceeds simulator world bounds.

Result result
string entity_name                      # Spawned entity full name, guaranteed to be unique in the simulation.
                                        # If allow_renaming is true, it may differ from the request name field.
== simulation_interfaces/srv/DeleteEntity
# Remove an entity (a robot, other object) from the simulation.
# Support for this interface is indicated through the DELETING value in GetSimulationFeatures.

string entity                         # Entity identified by its unique name with a namespace,
                                      # as returned by SpawnEntity or GetEntities.

---

Result result
== simulation_interfaces/srv/GetEntities
# Get objects in the scene which can be interacted with, e.g. with using SetEntityState.
# You can get further information about entities through GetEntityInfo and GetEntityState services.
# There is also a GetEntitiesStates service if you would like to get state for each entity.

EntityFilters filters                               # Optional filters for the query, including name, category, tags,
                                                    # and overlap filters.

---

Result result
string[] entities                                   # Unique names of all entities matching the filters.
== simulation_interfaces/srv/GetEntitiesStates
# Get objects in the scene which can be interacted, e.g. with using SetEntityState.
# Use GetEntities service instead if EntityState information for all entities is not needed.
# Support for this interface is indicated through the ENTITY_STATE_GETTING value in GetSimulationFeatures.

EntityFilters filters                               # Optional filters for the query, including name, category, tags,
                                                    # and overlap filters.

---

Result result
string[] entities                                   # Unique names of all entities matching the filters.
EntityState[] states                                # States for these entities.
== simulation_interfaces/srv/GetEntityState
# Get state of an entity.
# Support for this interface is indicated through the ENTITY_STATE_GETTING value in GetSimulationFeatures.

string entity                         # Entity identified by its unique name as returned by GetEntities / SpawnEntity.

---

Result result
EntityState state                     # Entity ground truth state. Valid when result.result = OK.
== simulation_interfaces/srv/SetEntityState
# Set a state of an object, which will result in an instant change in its pose and/or twist.
# Support for this interface is indicated through the ENTITY_STATE_SETTING value in GetSimulationFeatures.

string entity                           # Entity identified by its unique name as returned by GetEntities / SpawnEntity.
EntityState state                       # New state to set immediately. The timestamp in header is ignored.
                                        # If non-zero twist or acceleration is requested for static object, the service call
                                        # fails and RESULT_OPERATION_FAILED is returned.
                                        # Note that the acceleration field may be ignored by simulators.
bool set_pose                           # Flags to choose whether pose, twist or acceleration should be set or ignored.
bool set_twist                          # These can be used to choose which EntityState properties to set.
bool set_acceleration

---

# Additional result.result_code values for this service. Check result.error_message for further details.
uint8 INVALID_POSE          = 101       # initial_pose is invalid, such as when the quaternion is invalid or position
                                        # exceeds simulator world bounds.

Result result
== simulation_interfaces/srv/GetEntityInfo
# Get type and other information about an entity.
# Support for this interface is indicated through the ENTITY_INFO_GETTING value in GetSimulationFeatures.

string entity                         # Entity identified by its unique name as returned by GetEntities.

---

Result result
EntityInfo info                       # Only valid if result.result_code is OK.
== simulation_interfaces/srv/GetSimulationState
# Gets the simulation state (paused, playing, stopped)
# Support for this interface is indicated through the SIMULATION_STATE_GETTING value in GetSimulationFeatures.

---

SimulationState state                      # Current state of the simulation.

Result result
== simulation_interfaces/srv/SetSimulationState
# Change the simulation state
# Support for this interface is indicated through the SIMULATION_STATE_SETTING value in GetSimulationFeatures.
# Support for setting STATE_PAUSED is determined by SIMULATION_STATE_PAUSE feature.

SimulationState state                      # Target state to set for the simulation.

---

uint8 ALREADY_IN_TARGET_STATE   = 101      # Additional result type for this call, which means simulation was already in
                                           # the target state (e.g. was already stopped when STATE_STOPPED was requested).
uint8 STATE_TRANSITION_ERROR    = 102      # The simulator failed to transition to the target state. This might happen
                                           # especially with the transition to STATE_PLAYING from STATE_STOPPED.
                                           # See result.error_message for details.
uint8 INCORRECT_TRANSITION      = 103      # Incorrect transition (pausing when in stopped state).

Result result
== simulation_interfaces/srv/ResetSimulation
# Reset the simulation to the start, including the entire scene and the simulation time.
# Objects that were dynamically spawned are de-spawned.
# Support for this interface is indicated through the SIMULATION_RESET value in GetSimulationFeatures,
# and supported scopes are further detailed by SIMULATION_RESET_TIME, SIMULATION_RESET_STATE, and SIMULATION_RESET_SPAWNED.

uint8 SCOPE_DEFAULT       = 0             # same as SCOPE_ALL.
uint8 SCOPE_TIME          = 1             # Reset simulation time to start.
uint8 SCOPE_STATE         = 2             # Reset state such as poses and velocities. This may include state randomization
                                          # if such feature is available and turned on.
uint8 SCOPE_SPAWNED       = 4             # De-spawns all spawned entities.
uint8 SCOPE_ALL           = 255           # Fully resets simulation to the start, as if it was closed and launched again.

uint8 scope                               # Scope of the reset. Note that simulators might only support some scopes.
                                          # This is a bit field which may be checked for each scope e.g. scope & SCOPE_TIME.

---

Result result
== simulation_interfaces/srv/StepSimulation
# Assuming the simulation is paused, simulate a finite number of steps and return to paused state.
# The service only returns once stepping is complete, which might take considerable time.
# There is an alternative in SimulateSteps action, which is worth considering for a multi-step interface.
# Support for this interface is indicated through the STEP_SIMULATION_SINGLE and STEP_SIMULATION_MULTIPLE values
# in GetSimulationFeatures, for steps = 1 and steps > 1 correspondingly.

uint64 steps 1                      # Step through the simulation loop this many times.

---

Result result                       # Calling with simulation not paused will return RESULT_OPERATION_FAILED and error message.
== simulation_interfaces/srv/GetSimulatorFeatures
# Get a list of features supported by the simulator.
# Simulators adhering to the standard need to implement at least this interface.

---

SimulatorFeatures features
== simulation_interfaces/msg/Resource
# This message is used to specify a resource, either by a URI or by its string content.

string uri              # If uri field is empty, resource_string must not be empty.

string resource_string  # An entity definition file passed as a string, only used if uri is empty.
                        # If uri field is not empty, resource_string field will be ignored.
                        # Simulators may support spawning from a file generated on the fly (e.g. XACRO).
== simulation_interfaces/msg/Result
# Result code and message for service calls.
# Note that additional results for specific services can defined within them using values above 100.

uint8 RESULT_FEATURE_UNSUPPORTED   = 0    # Feature is not supported by the simulator, check GetSimulatorFeatures.
                                          # While feature support can sometimes be deduced from presence of corresponding
                                          # service / action interface, in other cases it is about supporting certain
                                          # call parameters, formats and options within interface call.
uint8 RESULT_OK                    = 1
uint8 RESULT_NOT_FOUND             = 2    # No match for input (such as when entity name does not exist).
uint8 RESULT_INCORRECT_STATE       = 3    # Simulator is in an incorrect state for this interface call, e.g. a service
                                          # requires paused state but the simulator is not paused.
uint8 RESULT_OPERATION_FAILED      = 4    # Request could not be completed successfully even though feature is supported
                                          # and the input is correct; check error_message for details.
                                          # Implementation rule: check extended codes for called service
                                          #  (e.g. SpawnEntity) to provide a return code which is more specific.

uint8 result                              # Result to be checked on return from service interface call
string error_message                      # Additional error description when useful.
== simulation_interfaces/msg/EntityState
# Entity current pose, twist and acceleration

std_msgs/Header header                  # Reference frame and timestamp for pose and twist. Empty frame defaults to world.
geometry_msgs/Pose pose                 # Pose in reference frame, ground truth.
geometry_msgs/Twist twist               # Ground truth linear and angular velocities
                                        # observed in the frame specified by header.frame_id
                                        # See https://github.com/ros2/common_interfaces/pull/240 for conventions.
geometry_msgs/Accel acceleration        # Linear and angular acceleration ground truth, following the same convention.
== simulation_interfaces/msg/EntityFilters
# A set of filters to apply to entity queries. See GetEntities, GetEntitiesStates.

string filter                                       # Optional, defaults to empty. Return entities with matching names.
                                                    # Entity names are matched with the filter regular expression.
                                                    # An empty filter will result in all entities being returned.
                                                    # The regular expression syntax is POSIX Extended,
                                                    # see https://pubs.opengroup.org/onlinepubs/9799919799/ definitions.
                                                    # Applies together with other filters (categories, tags).
EntityCategory[] categories                         # Optional, defaults to empty, which means no category filter.
                                                    # Entities matching any of the categories will be returned.
                                                    # To get entity category, use GetEntityInfo.
                                                    # Applies together with other filters (filter, tags).
                                                    # Check ENTITY_CATEGORIES in GetSimulatorFeatures to determine if
                                                    # your simulator supports entity categories.
TagsFilter tags                                     # Tags filter to apply. To get entity tags, use GetEntityInfo.
                                                    # Applies together with other filters (filter, categories).
                                                    # Check support for this feature (ENTITY_TAGS) in GetSimulationFeatures.
Bounds bounds                                       # if bounds are not empty, the overlap filter is applied
                                                    # and entities overlapping with bounds will be returned.
                                                    # Note that not all bound types might be supported by the simulator,
                                                    # though at least TYPE_SPHERE needs to be supported.
                                                    # Check ENTITY_BOUNDS_BOX and ENTITY_BOUNDS_CONVEX in GetSimulationFeatures
                                                    # to determine whether your simulator supports other bound types.
                                                    # If service is called with filter bounds set to an unsupported type,
                                                    # a FEATURE_UNSUPPORTED result will be returned.
== simulation_interfaces/msg/EntityCategory
# Entity major category, which often warrants a specific way to handle such entity, e.g. when handling humans
# or mapping persistence for dynamic vs static objects.

uint8 CATEGORY_OBJECT         = 0    # Generic or unspecified type.
uint8 CATEGORY_ROBOT          = 1    # A broad category for mobile robots, arms, drones etc.,
                                     # usually with ROS 2 interfaces.
uint8 CATEGORY_HUMAN          = 2    # Simulated humans, e.g. pedestrians, warehouse workers.
                                     # Compared to CATEGORY_DYNAMIC_OBJECT, humans are often expected to be treated
                                     # exceptionally in regards to safety constraints.
uint8 CATEGORY_DYNAMIC_OBJECT = 4    # Vehicles, animals, mobile obstacles, typically to present a detection and
                                     # tracking challenge, such as when simulation is used to test robot perception
                                     # or navigation stack.
uint8 CATEGORY_STATIC_OBJECT  = 5    # Any object which is static, e.g. not supposed to change its pose
                                     # unless by means of SetEntityState.

uint8 category
== simulation_interfaces/msg/EntityInfo
# Entity type and additional information

EntityCategory category     # Major category for the entity. Extra entity type distinction can be made through tags.
string description          # optional: verbose, human-readable description of the entity.
string[] tags               # optional: tags which are useful for filtering and categorizing entities further.
== simulation_interfaces/msg/Bounds
# Bounds which are useful in several contexts, e.g. to avoid spawning with other object overlap,
# or parking in a spot that is too small.
# Certain goals or points might be valid for a small object, but not suitable for a large one,
# or a differently shaped one.
# Bounds can be also checked to ensure certain scenario conditions are met.
# For entities, these limits are relative to entity's canonical link transform, following ROS rep-103 convention.

# As bounds are optional in most interfaces, TYPE_EMPTY signifies empty bounds, to be understood as "unbounded".
# Otherwise, the fields are expected to define a valid volume.
# For spawning with a named pose, you should check whether the entity simulation model fits within the bounds
# before calling SpawnEntity, to avoid overlaps and unstable behavior.

# bounds type
uint8 TYPE_EMPTY         = 0      # No bounds. The points vector will be empty.
uint8 TYPE_BOX           = 1      # Axis-aligned bounding box, points field should have two values,
                                  # which are upper right and lower left corners of the box.
uint8 TYPE_CONVEX_HULL   = 2      # Points define a convex hull (at least 3 non-collinear points).
uint8 TYPE_SPHERE        = 3      # A sphere with center and radius. First element of points vector is the center.
                                  # The x field of the second point of the vector is the radius (y and z are ignored).


uint8 type
geometry_msgs/Vector3[] points           # Points defining the bounded area. Check type field to determine semantics.
                                         # Valid sizes are zero (no bounds), 2 (sphere or box, depending on type field),
                                         # and 3 or more (convex hull).
== simulation_interfaces/msg/TagsFilter
# An utility message type for specification of tag-based filtering

string[] tags                           # Optional, defaults to empty, which means no tags filter.
                                        # Results matching any or all of tags will be returned, depending
                                        # on tags_filter_mode.

uint8 FILTER_MODE_ANY    = 0            # Filter with OR mode (any tag can match).
uint8 FILTER_MODE_ALL    = 1            # Filter with AND mode (all tags need to match).

uint8 filter_mode                       # Set to control filter application for tags.
== simulation_interfaces/msg/SimulationState
# Simulation states used in SetSimulationState and returned in GetSimulationState

uint8 STATE_STOPPED          = 0           # Simulation is stopped, which is equivalent to pausing and resetting with ALL_PAUSED.
                                           # This is typically the default state when simulator is launched.
                                           # Stopped simulation can be played. It can also be paused, which means
                                           # starting simulation in a paused state immediately,
                                           # without any time steps for physics or simulated clock ticks.

uint8 STATE_PLAYING          = 1           # Simulation is playing, can be either paused or stopped.

uint8 STATE_PAUSED           = 2           # Simulation is paused, can be either stopped (which will reset it) or played.

uint8 STATE_QUITTING         = 3           # Closing the simulator application. Switching from STATE_PLAYING or STATE_PAUSED
                                           # states is expected to stop the simulation first, and then exit.
                                           # Simulation interfaces will become unavailable after quitting.
                                           # Running simulation application is outside of the simulation interfaces as
                                           # there is no service to handle the call when the simulator is not up.

uint8 STATE_NO_WORLD         = 4           # Simulation world is currently unloaded.
                                           # The simulation is inactive and cannot be started, stopped, or paused.

uint8 STATE_LOADING_WORLD    = 5           # Simulation world is currently loading.
                                           # The simulation is inactive while world is loading and cannot be started, stopped, or paused.
uint8 state
== simulation_interfaces/msg/SimulatorFeatures
# Features supported by the simulator.

uint8 SPAWNING                  = 0       # Supports spawn interface (SpawnEntity).
uint8 DELETING                  = 1       # Supports deleting entities (DeleteEntity).
uint8 NAMED_POSES               = 2       # Supports predefined named poses (GetNamedPoses).
uint8 POSE_BOUNDS               = 3       # Supports pose bounds (GetNamedPoseBounds).
uint8 ENTITY_TAGS               = 4       # Supports entity tags in interfaces using EntityFilters, such as GetEntities.
uint8 ENTITY_BOUNDS             = 5       # Supports entity bounds (GetEntityBounds).
uint8 ENTITY_BOUNDS_BOX         = 6       # Supports entity filtering with bounds with TYPE_BOX.
uint8 ENTITY_BOUNDS_CONVEX      = 7       # Supports entity filtering with Bounds TYPE_CONVEX_HULL.
uint8 ENTITY_CATEGORIES         = 8       # Supports entity categories, such as in use with EntityFilters or SetEntityInfo.
uint8 SPAWNING_RESOURCE_STRING  = 9       # Supports SpawnEntity resource_string field.

uint8 ENTITY_STATE_GETTING      = 10      # Supports GetEntityState interface.
uint8 ENTITY_STATE_SETTING      = 11      # Supports SetEntityState interface.
uint8 ENTITY_INFO_GETTING       = 12      # Supports GetEntityInfo interface.
uint8 ENTITY_INFO_SETTING       = 13      # Supports SetEntityInfo interface.
uint8 SPAWNABLES                = 14      # Supports GetSpawnables interface.

uint8 SIMULATION_RESET          = 20      # Supports one or more ways to reset the simulation through ResetSimulation.
uint8 SIMULATION_RESET_TIME     = 21      # Supports SCOPE_TIME flag for resetting.
uint8 SIMULATION_RESET_STATE    = 22      # Supports SCOPE_STATE flag for resetting.
uint8 SIMULATION_RESET_SPAWNED  = 23      # Supports SCOPE_SPAWNED flag for resetting.
uint8 SIMULATION_STATE_GETTING  = 24      # Supports GetSimulationState interface.
uint8 SIMULATION_STATE_SETTING  = 25      # Supports SetSimulationState interface. Check SIMULATION_STATE_PAUSE feature
                                          # for setting STATE_PAUSED.
uint8 SIMULATION_STATE_PAUSE    = 26      # Supports the STATE_PAUSED SimulationState in SetSimulationState interface.

uint8 STEP_SIMULATION_SINGLE    = 31      # Supports single stepping through simulation with StepSimulation interface.
uint8 STEP_SIMULATION_MULTIPLE  = 32      # Supports multi-stepping through simulation, either through StepSimulation.
                                          # service or through SimulateSteps action.
uint8 STEP_SIMULATION_ACTION    = 33      # Supports SimulateSteps action interface.

uint8 WORLD_LOADING             = 40      # Supports LoadWorld interface
uint8 WORLD_RESOURCE_STRING     = 41      # Supports LoadWorld resource_string field
uint8 WORLD_TAGS                = 42      # Supports world tags and tag filtering
uint8 WORLD_UNLOADING           = 43      # Supports UnloadWorld interface
uint8 WORLD_INFO_GETTING        = 44      # Supports GetCurrentWorld interface
uint8 AVAILABLE_WORLDS          = 45      # Supports GetAvailableWorlds interface

uint8 SPAWNING_ENTITIES         = 50      # Support spawn multiple entities

uint16[] features                         # A list of simulation features as specified by the list above.

# A list of additional supported formats for spawning, which might be empty. Values may include
#  * sdf (SDFormat)
#  * urdf (Unified Robot Description Format)
#  * usd (Universal Scene Description)
#  * mjcf (MuJoCo's XML format)
# or whatever simulator-native formats that are supported. 
string[] spawn_formats
string custom_info                       # Optional: extra information for the caller, which could point to
                                         # documentation, version compatibility and other useful meta information.
`;
