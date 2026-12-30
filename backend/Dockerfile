FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml .
COPY src/main ./src/main
RUN --mount=type=cache,target=/root/.m2/repository mvn -B -ntp -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /build/target/*.jar app.jar
USER 10001:10001
ENV SERVER_ADDRESS=0.0.0.0 \
    SPRING_PROFILES_ACTIVE=prod \
    SERVER_SERVLET_SESSION_COOKIE_SECURE=true
EXPOSE 10000
CMD ["sh", "-c", "exec java -XX:MaxRAMPercentage=50.0 -jar app.jar --server.port=\"${PORT:-10000}\""]
