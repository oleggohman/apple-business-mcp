# Apple Business API reference (snapshot)

Source: https://developer.apple.com/documentation/applebusinessapi — snapshot taken 2026-12-10 (API 2.9, 2026-12-08).
Hosts: business.api -> https://api-business.apple.com, school.api -> https://api-school.apple.com.
Apple School Manager API supports only: Assign or Unassign Devices to a Device Management Service; Get AppleCare Coverage Information for a Device; Get All Device IDs for a Device Management Service; Get Device Management Services; Get Device Management Service Information; Get Organization Devices; Get Device Information; Get Organization Device Activity Information; Get the Activation Lock Status for a Device; Get the Assigned Device Management Service ID for a Device; Get the Assigned Device Management Service Information for a Device.

## Auth
- Token POST: https://account.apple.com/auth/oauth2/token (form-encoded, grant_type=client_credentials, client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer, client_assertion, client_id, scope).
- Client assertion JWT: ES256, header {alg, kid, typ:JWT}; claims sub=iss=client_id, aud=https://account.apple.com/auth/oauth2/v2/token (NOTE the /v2 form differs from the POST URL), iat, exp (<=180d), jti uuid.

## Endpoints (path | title | params; * = required)
| Endpoint | Title | Params |
|---|---|---|
| `DELETE /v1/blueprints/{id}` | Delete a Blueprint | path:id* |
| `DELETE /v1/blueprints/{id}/relationships/apps` | Remove Apps from a Blueprint | path:id* |
| `DELETE /v1/blueprints/{id}/relationships/configurations` | Remove Configurations from a Blueprint | path:id* |
| `DELETE /v1/blueprints/{id}/relationships/orgDevices` | Remove Devices from a Blueprint | path:id* |
| `DELETE /v1/blueprints/{id}/relationships/packages` | Remove Packages from a Blueprint | path:id* |
| `DELETE /v1/blueprints/{id}/relationships/userGroups` | Remove User Groups from a Blueprint | path:id* |
| `DELETE /v1/blueprints/{id}/relationships/users` | Remove Users from a Blueprint | path:id* |
| `DELETE /v1/configurations/{id}` | Delete a Configuration | path:id* |
| `DELETE /v1/mdmServers/{id}` | Delete a Device Management Service | path:id* |
| `DELETE /v1/webhooks/{id}` | Delete a Webhook | path:id* |
| `GET /v1/apps` | Get Apps | query:fields[apps], query:limit |
| `GET /v1/apps/{id}` | Get App Information | path:id*, query:fields[apps] |
| `GET /v1/auditEvents` | Get Audit Events | query:filter[startTimestamp]*, query:filter[endTimestamp]*, query:filter[actorId], query:filter[subjectId], query:filter[type], query:limit, query:fields[auditEvents], query:cursor |
| `GET /v1/blueprints` | Get Blueprints | query:fields[blueprints], query:limit, query:include, query:limit[apps], query:limit[configurations], query:limit[packages], query:limit[orgDevices], query:limit[users], query:limit[userGroups] |
| `GET /v1/blueprints/{id}` | Get Blueprint Information | path:id*, query:fields[blueprints], query:include, query:limit[apps], query:limit[configurations], query:limit[packages], query:limit[orgDevices], query:limit[users], query:limit[userGroups] |
| `GET /v1/blueprints/{id}/relationships/apps` | Get App IDs for a Blueprint | path:id*, query:limit |
| `GET /v1/blueprints/{id}/relationships/configurations` | Get Configuration IDs for a Blueprint | path:id*, query:limit |
| `GET /v1/blueprints/{id}/relationships/orgDevices` | Get Device IDs for a Blueprint | path:id*, query:limit |
| `GET /v1/blueprints/{id}/relationships/packages` | Get Package IDs for a Blueprint | path:id*, query:limit |
| `GET /v1/blueprints/{id}/relationships/userGroups` | Get User Group IDs for a Blueprint | path:id*, query:limit |
| `GET /v1/blueprints/{id}/relationships/users` | Get User IDs for a Blueprint | path:id*, query:limit |
| `GET /v1/configurations` | Get Configurations | query:fields[configurations], query:limit |
| `GET /v1/configurations/{id}` | Get Configuration Information | path:id*, query:fields[configurations] |
| `GET /v1/mdmCommandExecutions/{id}` | Get Device Management Command Execution Status | path:id*, query:fields[mdmCommandExecutions] |
| `GET /v1/mdmDevices` | Get Devices Enrolled in Apple Device Management Service | query:fields[mdmDevices], query:limit, query:cursor, query:filter[serialNumber], query:filter[deviceName], query:filter[productFamily], query:filter[modelName], query:filter[model], query:filter[osVersion], query:filter[osVersion][GT], query:filter[osVersion][GTE], query:filter[osVersion][LT], query:filter[osVersion][LTE], query:filter[osVersionIsRelease], query:filter[platform], query:filter[deviceCapacity], query:filter[enrollmentType], query:filter[udid], query:filter[buildVersion], query:filter[isSupervised], query:filter[isAppleSilicon], query:filter[isMultiUser], query:filter[isSystemIntegrityProtectionEnabled], query:filter[isFirewallEnabled], query:filter[isFileVaultEnabled], query:filter[lastCheckIn], query:filter[lastCheckIn][GT], query:filter[lastCheckIn][GTE], query:filter[lastCheckIn][LT], query:filter[lastCheckIn][LTE], query:filter[lastEnrollment], query:filter[lastEnrollment][GT], query:filter[lastEnrollment][GTE], query:filter[lastEnrollment][LT], query:filter[lastEnrollment][LTE], query:filter[availableDeviceCapacityInBytes], query:filter[availableDeviceCapacityInBytes][GT], query:filter[availableDeviceCapacityInBytes][GTE], query:filter[availableDeviceCapacityInBytes][LT], query:filter[availableDeviceCapacityInBytes][LTE], query:filter[deviceCapacityInBytes], query:filter[deviceCapacityInBytes][GT], query:filter[deviceCapacityInBytes][GTE], query:filter[deviceCapacityInBytes][LT], query:filter[deviceCapacityInBytes][LTE], query:filter[bundleId], query:filter[appName], query:filter[appVersion], query:filter[appVersion][GT], query:filter[appVersion][GTE], query:filter[appVersion][LT], query:filter[appVersion][LTE] |
| `GET /v1/mdmDevices/{id}/details` | Get Details for a Device Enrolled in Apple Device Management Service | path:id*, query:fields[mdmDeviceDetails] |
| `GET /v1/mdmServers` | Get Device Management Services | query:fields[mdmServers], query:limit |
| `GET /v1/mdmServers/{id}` | Get Device Management Service Information | path:id*, query:fields[mdmServers] |
| `GET /v1/mdmServers/{id}/relationships/devices` | Get the Device Serial Numbers for a Device Management Service | path:id*, query:limit |
| `GET /v1/organizationalUnits` | Get Organizational Units | query:fields[organizationalUnits], query:limit |
| `GET /v1/organizationalUnits/{id}` | Get Organizational Unit Information | path:id*, query:fields[organizationalUnits] |
| `GET /v1/organizationalUnits/{id}/relationships/users` | Get All User IDs for an Organizational Unit | path:id*, query:limit |
| `GET /v1/orgDeviceActivities/{id}` | Get Organization Device Activity Information | path:id*, query:fields[orgDeviceActivities] |
| `GET /v1/orgDevices` | Get Organization Devices | query:fields[orgDevices], query:limit, query:cursor, query:filter[serialNumber], query:filter[productFamily], query:filter[purchaseSourceType], query:filter[orderNumber], query:filter[status], query:filter[addedToOrgDateTime], query:filter[addedToOrgDateTime][GT], query:filter[addedToOrgDateTime][GTE], query:filter[addedToOrgDateTime][LT], query:filter[addedToOrgDateTime][LTE], query:filter[orderDateTime], query:filter[orderDateTime][GT], query:filter[orderDateTime][GTE], query:filter[orderDateTime][LT], query:filter[orderDateTime][LTE] |
| `GET /v1/orgDevices/{id}` | Get Device Information | path:id*, query:fields[orgDevices] |
| `GET /v1/orgDevices/{id}/activationLockStatus` | Get the Activation Lock Status for a Device | path:id*, query:fields[activationLockStatus] |
| `GET /v1/orgDevices/{id}/appleCareCoverage` | Get AppleCare coverage Information for a Device | path:id*, query:fields[appleCareCoverage], query:limit |
| `GET /v1/orgDevices/{id}/assignedServer` | Get the Assigned Device Management Service Information for a Device | path:id*, query:fields[mdmServers] |
| `GET /v1/orgDevices/{id}/relationships/assignedServer` | Get the Assigned Device Management Service ID for a Device | path:id* |
| `GET /v1/packages` | Get Packages | query:fields[packages], query:limit |
| `GET /v1/packages/{id}` | Get Package Information | path:id*, query:fields[packages] |
| `GET /v1/userGroups` | Get User Groups | query:fields[userGroups], query:limit |
| `GET /v1/userGroups/{id}` | Get User Group Information | path:id*, query:fields[userGroups] |
| `GET /v1/userGroups/{id}/relationships/users` | Get User IDs for a User Group | path:id*, query:limit |
| `GET /v1/users` | Get Users | query:fields[users], query:limit |
| `GET /v1/users/{id}` | Get User Information | path:id*, query:fields[users] |
| `GET /v1/webhooks` | Get Webhooks | query:fields[webhooks], query:limit, query:cursor |
| `GET /v1/webhooks/{id}` | Get Webhook Information | path:id*, query:fields[webhooks] |
| `GET /v1/webhooks/{id}/deliveries` | Get All Deliveries for a Webhook | path:id*, query:filter[deliveryState], query:filter[createdDateTimeAtOrAfter], query:filter[createdDateTimeAtBefore], query:fields[webhookDeliveries], query:fields[webhookEvents], query:limit, query:cursor, query:include |
| `PATCH /v1/blueprints/{id}` | Update a Blueprint | path:id* |
| `PATCH /v1/configurations/{id}` | Update a Configuration | path:id* |
| `PATCH /v1/mdmServers/{id}` | Update a Device Management Service | path:id* |
| `PATCH /v1/webhooks/{id}` | Update a Webhook | path:id* |
| `POST /v1/blueprints` | Create a Blueprint |  |
| `POST /v1/blueprints/{id}/relationships/apps` | Add Apps to a Blueprint | path:id* |
| `POST /v1/blueprints/{id}/relationships/configurations` | Add Configurations to a Blueprint | path:id* |
| `POST /v1/blueprints/{id}/relationships/orgDevices` | Add Devices to a Blueprint | path:id* |
| `POST /v1/blueprints/{id}/relationships/packages` | Add Packages to a Blueprint | path:id* |
| `POST /v1/blueprints/{id}/relationships/userGroups` | Add User Groups to a Blueprint | path:id* |
| `POST /v1/blueprints/{id}/relationships/users` | Add Users to a Blueprint | path:id* |
| `POST /v1/configurations` | Create a Configuration |  |
| `POST /v1/mdmCommandExecutions` | Execute a Device Management Command |  |
| `POST /v1/mdmServers` | Create a Device Management Service |  |
| `POST /v1/orgDeviceActivities` | Assign or Unassign Devices to a Device Management Service or Release Devices |  |
| `POST /v1/webhookDeliveries` | Create a WebhookDelivery |  |
| `POST /v1/webhookPings` | Create a WebhookPing |  |
| `POST /v1/webhooks` | Create a Webhook |  |

## Pagination
JSON:API: `data` array, `links.next` absolute URL carries the cursor.

## Enums
- **WebhookEventType**: `ORG_DEVICE_ATTRIBUTE_CHANGED`, `ORG_DEVICE_ATTRIBUTE_MIGRATION_DETAILS_CHANGED`, `ORG_DEVICE_RELATIONSHIP_ASSIGNED_SERVER_CHANGED`, `ORG_DEVICE_RELATIONSHIP_WARRANTY_CHANGED`
- **MdmServerProductFamily**: `APPLE_TV`, `IPAD`, `IPHONE`, `IPOD`, `MAC`, `VISION`, `WATCH`
- **OrgDeviceActivityType**: `ASSIGN_DEVICES`, `UNASSIGN_DEVICES`, `ASSIGN_DEVICES_WITH_MDM_MIGRATION_DEADLINE`, `UPDATE_MDM_MIGRATION_DEADLINE`, `CANCEL_MDM_MIGRATION`, `RELEASE_DEVICES`
- **ConfigurationPlatform**: `PLATFORM_MACOS`, `PLATFORM_IOS`, `PLATFORM_TVOS`, `PLATFORM_VISIONOS`
- **ConfigurationType**: `AIR_DROP`, `AIR_PRINT`, `APP_ACCESS`, `APPLE_INTELLIGENCE_SIRI`, `APPLICATION_LAYER_FIREWALL`, `AUTHENTICATION_SCREEN_LOCK`, `CERTIFICATE`, `CONFERENCE_ROOM_DISPLAY`, `CONTENT_CACHING`, `CUSTOM_PROFILE`, `CUSTOM_SETTING`, `DATA_MANAGEMENT`, `ENERGY_SAVER`, `FILE_VAULT`, `GATE_KEEPER`, `ICLOUD`, `LOGIN_WINDOW`, `MEDIA_MANAGEMENT`, `SOFTWARE_UPDATE`, `VPN`, `WEB_CLIP`, `WEB_FILTER`, `WIFI`
- **MdmCommandType**: `DEVICE_LOCK`, `ERASE_DEVICE`, `CLEAR_PASSCODE`, `SET_RECOVERY_LOCK`, `ROTATE_FILE_VAULT_KEY`, `SET_FIRMWARE_PASSWORD`, `ENABLE_LOST_MODE`, `DISABLE_LOST_MODE`, `PLAY_LOST_MODE_SOUND`
- **MdmCommandExecution channel**: `DEVICE` (from Apple example; schema says string).

## Write request bodies
Resource `type` strings: orgDeviceActivities, orgDevices, mdmServers, mdmCommandExecutions, blueprints, configurations, apps, packages, users, userGroups, webhooks, webhookDeliveries, webhookPings.

Example — assign devices:
```json
{"data":{"type":"orgDeviceActivities","attributes":{"activityType":"ASSIGN_DEVICES"},
 "relationships":{"mdmServer":{"data":{"type":"mdmServers","id":"<id>"}},
 "devices":{"data":[{"type":"orgDevices","id":"<serial>"}]}}}}
```
ASSIGN_DEVICES_WITH_MDM_MIGRATION_DEADLINE needs attributes.activityTypeMetadata.mdmMigrationDeadlineDateTime (ISO 8601, <= 90 days ahead).

Example — MDM command:
```json
{"data":{"type":"mdmCommandExecutions","attributes":{"commandType":"DEVICE_LOCK","channel":"DEVICE",
 "targets":[{"serialNumber":"<serial>"}],"commandParam":{"message":"...","phoneNumber":"..."}}}}
```
Max 100 targets. Lost Mode devices reject other commands (error 12078).

Blueprint linkage add/remove (POST/DELETE /v1/blueprints/{id}/relationships/<rel>): body `{"data":[{"type":"<rel type>","id":"..."}]}`.

Schema dump:
```
OrgDeviceActivityCreateRequest
  data*: OrgDeviceActivityCreateRequest.Data  The resource data.

MdmCommandExecutionCreateRequest
  data*: MdmCommandExecutionCreateRequest.Data  The resource data.

BlueprintCreateRequest
  data*: BlueprintCreateRequest.Data  The resource data for the new Blueprint.

BlueprintUpdateRequest
  data*: BlueprintUpdateRequest.Data  The resource data with updated attributes.

BlueprintAppsLinkagesRequest
  data*: [BlueprintAppsLinkagesRequest.Data]  The resource data with updated attributes.

ConfigurationCreateRequest
  data*: ConfigurationCreateRequest.Data  The resource data for the new Configuration.

ConfigurationUpdateRequest
  data*: ConfigurationUpdateRequest.Data  The resource data with updated attributes.

MdmServerCreateRequest
  data*: MdmServerCreateRequest.Data  The resource data for the new device management service.

MdmServerUpdateRequest
  data*: MdmServerUpdateRequest.Data  The resource data with the updates to apply to the device management service.

WebhookCreateRequest
  data*: WebhookCreateRequest.Data  The resource data for the new webhook.

WebhookUpdateRequest
  data*: WebhookUpdateRequest.Data  The resource data with updated attributes.

WebhookDeliveryCreateRequest
  data*: WebhookDeliveryCreateRequest.Data  The resource data for the new delivery.

WebhookPingCreateRequest
  data*: WebhookPingCreateRequest.Data  The resource data for the new ping.

MdmServerUpdateRequest.Data
  attributes: MdmServerUpdateRequest.Data.Attributes  
  id*: string  
  type*: string  

MdmServerCreateRequest.Data
  attributes*: MdmServerCreateRequest.Data.Attributes  
  type*: string  

BlueprintCreateRequest.Data
  attributes*: BlueprintCreateRequest.Data.Attributes  
  relationships: BlueprintCreateRequest.Data.Relationships  
  type*: string  

OrgDeviceActivityCreateRequest.Data
  attributes*: OrgDeviceActivityCreateRequest.Data.Attributes  The resource’s attributes.
  relationships*: OrgDeviceActivityCreateRequest.Data.Relationships  The types and IDs of the related data to update.
  type*: string  The resource type.

MdmCommandExecutionCreateRequest.Data
  attributes*: MdmCommandExecutionCreateRequest.Data.Attributes  
  type*: string  

WebhookCreateRequest.Data
  type*: string  The resource type.
  attributes*: WebhookCreateRequest.Data.Attributes  The attributes for the new webhook.

BlueprintAppsLinkagesRequest.Data
  id*: string  
  type*: string  

ConfigurationUpdateRequest.Data
  attributes: ConfigurationUpdateRequest.Data.Attributes  
  id*: string  
  type*: string  

ConfigurationCreateRequest.Data
  attributes*: ConfigurationCreateRequest.Data.Attributes  
  type*: string  

BlueprintUpdateRequest.Data
  attributes: BlueprintUpdateRequest.Data.Attributes  
  id*: string  
  relationships: BlueprintUpdateRequest.Data.Relationships  
  type*: string  

WebhookUpdateRequest.Data
  type*: string  The resource type.
  id*: string  The unique identifier of the webhook to update.
  attributes: WebhookUpdateRequest.Data.Attributes  The attributes to update.

MdmServerUpdateRequest.Data.Attributes
  defaultProductFamilies: [MdmServerProductFamily]  
  enableMdmDisownFlag: boolean  
  serverCertificate: MdmServerCertificate  
  serverName: string  

MdmServerCreateRequest.Data.Attributes
  enableMdmDisownFlag: boolean  
  serverCertificate*: MdmServerCertificate  
  serverName*: string  

WebhookDeliveryCreateRequest.Data
  type*: string  The resource type.
  relationships*: WebhookDeliveryCreateRequest.Data.Relationships  The relationships you include in the request.

BlueprintCreateRequest.Data.Attributes
  description: string  
  name*: string  

MdmCommandExecutionCreateRequest.Data.Attributes
  channel*: string  
  commandParam: MdmCommandParams  
  commandType*: MdmCommandType  
  targets*: [MdmCommandTarget]  

WebhookPingCreateRequest.Data
  type*: string  The resource type.
  relationships*: WebhookPingCreateRequest.Data.Relationships  The relationships you include in the request.

WebhookCreateRequest.Data.Attributes
  name*: string  The name of the webhook.
  enabled*: boolean  A Boolean value that indicates whether the webhook is enabled.
  eventTypes*: [WebhookEventType]  The event types that the webhook subscribes to. See  for possible values.
  secret*: string  The secret for the webhook. The API doesn’t return this value in responses.
  url*: uri  The URL that receives webhook event notifications.

OrgDeviceActivityCreateRequest.Data.Attributes
  activityType*: OrgDeviceActivityType  The type of activity you want to create.
  activityTypeMetadata: ActivityTypeMetadata  

ConfigurationUpdateRequest.Data.Attributes
  configuredForPlatforms: [ConfigurationPlatform]  
  customSettingsValues: CustomSettingsValues  
  name: string  

BlueprintUpdateRequest.Data.Attributes
  description: string  
  name: string  

ConfigurationCreateRequest.Data.Attributes
  configuredForPlatforms: [ConfigurationPlatform]  
  customSettingsValues: CustomSettingsValues  
  name*: string  
  type*: ConfigurationType  

MdmServerCertificate
  name*: string  The certificate’s file name.
  data*: byte  The Base64-encoded certificate data.

WebhookUpdateRequest.Data.Attributes
  name: string  The name of the webhook.
  enabled: boolean  A Boolean value that indicates whether the webhook is enabled.
  eventTypes: [WebhookEventType]  The event types that the webhook subscribes to. See  for possible values.
  secret: string  The secret for the webhook. The API doesn’t return this value in responses.
  url: uri  The URL that receives webhook event notifications.

MdmServerProductFamily


WebhookDeliveryCreateRequest.Data.Relationships
  template*: WebhookDeliveryCreateRequest.Data.Relationships.Template  The existing delivery that the new delivery is based on.

MdmCommandParams
  message: string  A message to display on the device Lock Screen. Applies to DEVICE_LOCK and ENABLE_LOST_MODE. ENABLE_LOST_MODE requires message, phoneNumber, or both.
  phoneNumber: string  A phone number to display on the device Lock Screen. Applies to DEVICE_LOCK and ENABLE_LOST_MODE.
  newPassword: string  The new password to set. Applies to SET_RECOVERY_LOCK and SET_FIRMWARE_PASSWORD.
  currentPassword: string  The current password, if one is already set. Applies to SET_RECOVERY_LOCK and SET_FIRMWARE_PASSWORD.
  preserveDataPlan: boolean  Whether to preserve the cellular data plan when erasing the device. Applies to ERASE_DEVICE.
  disallowProximitySetup: boolean  Whether to prevent the erased device from using proximity setup. Applies to ERASE_DEVICE.
  keyType: string  The type of FileVault key to rotate. Applies to ROTATE_FILE_VAULT_KEY.
  password: string  A password value. Applies to SET_FIRMWARE_PASSWORD.
  footnote: string  A footnote to display on the device Lock Screen. Applies to ENABLE_LOST_MODE.

BlueprintCreateRequest.Data.Relationships
  apps: BlueprintCreateRequest.Data.Relationships.Apps  
  configurations: BlueprintCreateRequest.Data.Relationships.Configurations  
  orgDevices: BlueprintCreateRequest.Data.Relationships.OrgDevices  
  packages: BlueprintCreateRequest.Data.Relationships.Packages  
  userGroups: BlueprintCreateRequest.Data.Relationships.UserGroups  
  users: BlueprintCreateRequest.Data.Relationships.Users  

WebhookPingCreateRequest.Data.Relationships
  webhook*: WebhookPingCreateRequest.Data.Relationships.Webhook  The webhook to send the ping to.

WebhookEventType


BlueprintUpdateRequest.Data.Relationships
  apps: BlueprintUpdateRequest.Data.Relationships.Apps  
  configurations: BlueprintUpdateRequest.Data.Relationships.Configurations  
  orgDevices: BlueprintUpdateRequest.Data.Relationships.OrgDevices  
  packages: BlueprintUpdateRequest.Data.Relationships.Packages  
  userGroups: BlueprintUpdateRequest.Data.Relationships.UserGroups  
  users: BlueprintUpdateRequest.Data.Relationships.Users  

ConfigurationPlatform


OrgDeviceActivityType


CustomSettingsValues
  configurationProfile: byte  The XML content of the Configuration profile in Apple .plist format.
  filename: string  The filename for the Configuration profile (For example, Settings.mobileconfig).

WebhookDeliveryCreateRequest.Data.Relationships.Template
  data*: WebhookDeliveryCreateRequest.Data.Relationships.Template.Data  The type and ID of the related delivery.

MdmCommandType


BlueprintCreateRequest.Data.Relationships.Apps
  data: [BlueprintCreateRequest.Data.Relationships.Apps.Data]  

WebhookPingCreateRequest.Data.Relationships.Webhook
  data*: WebhookPingCreateRequest.Data.Relationships.Webhook.Data  The type and ID of the related webhook.

BlueprintUpdateRequest.Data.Relationships.Apps
  data: [BlueprintUpdateRequest.Data.Relationships.Apps.Data]  

ActivityTypeMetadata
  mdmMigrationDeadlineDateTime: date-time  The deadline, in ISO 8601 format, by which a device needs to complete its device management service migration.

WebhookDeliveryCreateRequest.Data.Relationships.Template.Data
  type*: string  The resource type.
  id*: string  The opaque resource ID that uniquely identifies the resource.

ConfigurationType


MdmCommandTarget
  serialNumber*: string  The serial number of the device. There is a max limit of 100 serial numbers.

WebhookPingCreateRequest.Data.Relationships.Webhook.Data
  type*: string  The resource type.
  id*: string  The opaque resource ID that uniquely identifies the resource.

BlueprintCreateRequest.Data.Relationships.Apps.Data
  id*: string  
  type*: string  

BlueprintUpdateRequest.Data.Relationships.Apps.Data
  id*: string  
  type*: string  

OrgDeviceActivityCreateRequest.Data.Relationships
  devices*: OrgDeviceActivityCreateRequest.Data.Relationships.Devices  
  mdmServer: OrgDeviceActivityCreateRequest.Data.Relationships.MdmServer  

BlueprintCreateRequest.Data.Relationships.Configurations
  data: [BlueprintCreateRequest.Data.Relationships.Configurations.Data]  

OrgDeviceActivityCreateRequest.Data.Relationships.Devices
  data*: [OrgDeviceActivityCreateRequest.Data.Relationships.Devices.Data]  

BlueprintUpdateRequest.Data.Relationships.Configurations
  data: [BlueprintUpdateRequest.Data.Relationships.Configurations.Data]  

BlueprintCreateRequest.Data.Relationships.Configurations.Data
  id*: string  
  type*: string  

OrgDeviceActivityCreateRequest.Data.Relationships.Devices.Data
  id*: string  The opaque resource ID that uniquely identifies the resource.
  type*: string  The resource type.

BlueprintUpdateRequest.Data.Relationships.Configurations.Data
  id*: string  
  type*: string  

BlueprintCreateRequest.Data.Relationships.OrgDevices
  data: [BlueprintCreateRequest.Data.Relationships.OrgDevices.Data]  

OrgDeviceActivityCreateRequest.Data.Relationships.MdmServer
  data*: OrgDeviceActivityCreateRequest.Data.Relationships.MdmServer.Data  

BlueprintUpdateRequest.Data.Relationships.OrgDevices
  data: [BlueprintUpdateRequest.Data.Relationships.OrgDevices.Data]  

BlueprintCreateRequest.Data.Relationships.OrgDevices.Data
  id*: string  
  type*: string  

OrgDeviceActivityCreateRequest.Data.Relationships.MdmServer.Data
  id*: string  The opaque resource ID that uniquely identifies the resource.
  type*: string  The resource type.

BlueprintUpdateRequest.Data.Relationships.OrgDevices.Data
  id*: string  
  type*: string  

BlueprintCreateRequest.Data.Relationships.Packages
  data: [BlueprintCreateRequest.Data.Relationships.Packages.Data]  

BlueprintUpdateRequest.Data.Relationships.Packages
  data: [BlueprintUpdateRequest.Data.Relationships.Packages.Data]  

BlueprintCreateRequest.Data.Relationships.Packages.Data
  id*: string  
  type*: string  

BlueprintUpdateRequest.Data.Relationships.Packages.Data
  id*: string  
  type*: string  

BlueprintCreateRequest.Data.Relationships.UserGroups
  data: [BlueprintCreateRequest.Data.Relationships.UserGroups.Data]  

BlueprintUpdateRequest.Data.Relationships.UserGroups
  data: [BlueprintUpdateRequest.Data.Relationships.UserGroups.Data]  

BlueprintCreateRequest.Data.Relationships.UserGroups.Data
  id*: string  
  type*: string  

BlueprintUpdateRequest.Data.Relationships.UserGroups.Data
  id*: string  
  type*: string  

BlueprintCreateRequest.Data.Relationships.Users
  data: [BlueprintCreateRequest.Data.Relationships.Users.Data]  

BlueprintUpdateRequest.Data.Relationships.Users
  data: [BlueprintUpdateRequest.Data.Relationships.Users.Data]  

BlueprintCreateRequest.Data.Relationships.Users.Data
  id*: string  
  type*: string  

BlueprintUpdateRequest.Data.Relationships.Users.Data
  id*: string  
  type*: string  
```
